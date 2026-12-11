from datetime import UTC, date, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import func, or_, select, true
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, aliased

from .api import Database, Name, User
from .ledger import wallet_balance_expression
from .ledger_models import BeneficiaryPayout, LedgerMovement, SalaryCredit, SplitOutcome, SplitRun
from .models import AdminAuditEvent, AdminProfile, Beneficiary, Profile, SplitRule, Wallet
from .provider_api import ATTEMPT_DURATION
from .provider_models import HePaidSalaryAccount, IdentityAttempt, SalaryAccount

HISTORY_LIMIT = 50


def require_admin(user: User, request: Request, response: Response) -> None:
    allowed = user.email_confirmed and user.id in request.app.state.settings.admin_user_ids
    engine = request.app.state.engine
    if engine is not None:
        try:
            with Session(engine) as session, session.begin():
                action = "admin_access_granted" if allowed else "admin_access_denied"
                session.add(AdminAuditEvent(actor_id=user.id, action=action))
        except SQLAlchemyError as exc:
            if allowed:
                raise HTTPException(503, "Admin audit storage is unavailable.") from exc
    elif allowed:
        raise HTTPException(503, "Admin audit storage is unavailable.")
    if not allowed:
        raise HTTPException(403, "PaySplit administrator access is required.")
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api/v1/admin", tags=["admin"], dependencies=[Depends(require_admin)])


class UserSummary(BaseModel):
    id: UUID
    joined: datetime
    masked_email: str | None
    kyc_status: str
    salary_kobo: int | None


class SalaryAccountSummary(BaseModel):
    provider: str
    status: str
    bank_name: str | None
    account_last_four: str | None


class RuleSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    name: str
    wallet_id: UUID | None
    beneficiary_id: UUID | None
    priority: int
    fixed_kobo: int | None
    percentage_bps: int | None
    status: str


class WalletSummary(BaseModel):
    id: UUID
    name: str
    category: str
    color: str | None
    target_kobo: int | None
    balance_kobo: int


class BeneficiarySummary(BaseModel):
    id: UUID
    name: str
    category: str
    bank_name: str
    account_last_four: str


class ExecutionSummary(BaseModel):
    id: UUID
    created_at: datetime
    pay_cycle: date
    trigger: str
    salary_kobo: int
    remaining_kobo: int


class OutcomeSummary(BaseModel):
    id: UUID
    run_id: UUID
    rule_name: str
    destination_type: str
    destination_id: UUID
    status: str
    payout_status: str | None
    requested_kobo: int
    allocated_kobo: int


class UserDetail(BaseModel):
    user: UserSummary
    financially_eligible: bool
    kyc_result: str
    kyc_updated_at: datetime | None
    salary_accounts: list[SalaryAccountSummary]
    rules: list[RuleSummary]
    wallets: list[WalletSummary]
    beneficiaries: list[BeneficiarySummary]
    executions: list[ExecutionSummary]
    outcomes: list[OutcomeSummary]


class ExecutionHistory(BaseModel):
    total_salary_kobo: int
    executions: list[ExecutionSummary]


class AdminProfileRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    first_name: str = ""
    last_name: str = ""
    phone: str | None = None


class AdminProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    first_name: Name
    last_name: Name
    phone: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\+[1-9][0-9]{7,14}$")] | None = None


def masked_email(email: str | None) -> str | None:
    if not email:
        return None
    local, _, domain = email.partition("@")
    return f"{local[:1]}•••@{domain[:1]}•••" if local and domain else None


def posted_salary():
    reversal = aliased(LedgerMovement)
    return select(SalaryCredit.owner_id, SalaryCredit.pay_cycle, LedgerMovement.amount_kobo).select_from(SalaryCredit).join(
        LedgerMovement, LedgerMovement.id == SalaryCredit.movement_id,
    ).outerjoin(reversal, reversal.reversal_of_id == LedgerMovement.id).where(reversal.id.is_(None))


def users_query():
    attempt = select(IdentityAttempt.status, IdentityAttempt.created_at).where(
        IdentityAttempt.owner_id == Profile.id,
    ).order_by(IdentityAttempt.created_at.desc(), IdentityAttempt.reference.desc()).limit(1).correlate(Profile).lateral()
    salary = posted_salary().where(SalaryCredit.owner_id == Profile.id).order_by(
        SalaryCredit.pay_cycle.desc(),
    ).limit(1).correlate(Profile).lateral()
    return select(Profile, attempt.c.status, attempt.c.created_at, salary.c.amount_kobo).select_from(Profile).outerjoin(
        attempt, true(),
    ).outerjoin(salary, true())


def kyc_result(profile, status, attempted_at) -> str:
    if profile.financially_eligible:
        return "Verified"
    if status == "pending":
        return "Pending" if attempted_at >= datetime.now(UTC) - ATTEMPT_DURATION else "Expired"
    return "Unsuccessful" if status == "rejected" else "Unverified"


def user_summary(profile, status, attempted_at, salary_kobo) -> UserSummary:
    result = kyc_result(profile, status, attempted_at)
    status = result.lower() if result in {"Verified", "Pending"} else "unverified"
    return UserSummary(id=profile.id, joined=profile.created_at, masked_email=masked_email(profile.notification_email),
                       kyc_status=status, salary_kobo=salary_kobo)


def execution_rows(session: Database, owner_id: UUID | None = None) -> list[ExecutionSummary]:
    query = select(
        SplitRun.id, SplitRun.created_at, SalaryCredit.pay_cycle, SplitRun.trigger, SplitRun.salary_kobo, SplitRun.remaining_kobo,
    ).join(SalaryCredit, SalaryCredit.id == SplitRun.salary_credit_id)
    if owner_id is not None:
        query = query.where(SplitRun.owner_id == owner_id)
    return [ExecutionSummary.model_validate(row) for row in session.execute(
        query.order_by(SplitRun.created_at.desc(), SplitRun.id.desc()).limit(HISTORY_LIMIT),
    ).mappings()]


@router.get("/me")
def admin_session() -> dict[str, str]:
    return {"role": "admin"}


@router.get("/profile", response_model=AdminProfileRead)
def read_admin_profile(user: User, session: Database) -> AdminProfileRead:
    profile = session.get(AdminProfile, user.id)
    return AdminProfileRead.model_validate(profile) if profile is not None else AdminProfileRead()


@router.put("/profile", response_model=AdminProfileRead)
def update_admin_profile(payload: AdminProfileUpdate, user: User, session: Database) -> AdminProfileRead:
    values = payload.model_dump()
    statement = insert(AdminProfile).values(actor_id=user.id, **values)
    changed = session.scalar(statement.on_conflict_do_update(
        index_elements=[AdminProfile.actor_id],
        set_=values,
        where=or_(
            AdminProfile.first_name.is_distinct_from(statement.excluded.first_name),
            AdminProfile.last_name.is_distinct_from(statement.excluded.last_name),
            AdminProfile.phone.is_distinct_from(statement.excluded.phone),
        ),
    ).returning(AdminProfile.actor_id))
    if changed is not None:
        session.add(AdminAuditEvent(actor_id=user.id, action="admin_profile_updated"))
    session.commit()
    return AdminProfileRead(**values)


@router.get("/users", response_model=list[UserSummary])
def list_users(session: Database) -> list[UserSummary]:
    return [user_summary(*row) for row in session.execute(users_query().order_by(Profile.created_at.desc(), Profile.id))]


@router.get("/executions", response_model=ExecutionHistory)
def execution_history(session: Database) -> ExecutionHistory:
    salary = posted_salary().subquery()
    total = session.scalar(select(func.coalesce(func.sum(salary.c.amount_kobo), 0)))
    return ExecutionHistory(total_salary_kobo=int(total), executions=execution_rows(session))


@router.get("/users/{owner_id}", response_model=UserDetail)
def get_user(owner_id: UUID, session: Database) -> UserDetail:
    row = session.execute(users_query().where(Profile.id == owner_id)).one_or_none()
    if row is None:
        raise HTTPException(404, "PaySplit user not found.")
    profile, status, attempted_at, _ = row
    accounts = []
    for provider, model in (("hepaid", HePaidSalaryAccount), ("paystack", SalaryAccount)):
        bank = session.execute(select(model.bank_name, func.right(model.account_number, 4)).where(
            model.owner_id == owner_id,
        )).one_or_none()
        if bank is not None:
            accounts.append(SalaryAccountSummary(provider=provider, status="ready" if bank[1] else "failed",
                                                 bank_name=bank[0], account_last_four=bank[1]))
    rules = session.scalars(select(SplitRule).where(SplitRule.owner_id == owner_id).order_by(
        SplitRule.priority, SplitRule.creation_order,
    ))
    wallets = session.execute(select(Wallet, wallet_balance_expression()).where(Wallet.owner_id == owner_id))
    beneficiaries = session.execute(select(
        Beneficiary.id, Beneficiary.name, Beneficiary.category, Beneficiary.bank_name, Beneficiary.account_last_four,
    ).where(Beneficiary.owner_id == owner_id)).mappings()
    executions = execution_rows(session, owner_id)
    outcomes = session.execute(select(
        SplitOutcome.id, SplitOutcome.run_id, SplitOutcome.rule_name, SplitOutcome.destination_type,
        SplitOutcome.destination_id, SplitOutcome.status, BeneficiaryPayout.status.label("payout_status"),
        SplitOutcome.requested_kobo, SplitOutcome.allocated_kobo,
    ).outerjoin(BeneficiaryPayout, BeneficiaryPayout.outcome_id == SplitOutcome.id).where(
        SplitOutcome.owner_id == owner_id, SplitOutcome.run_id.in_([run.id for run in executions]),
    ).order_by(SplitOutcome.position)).mappings()
    return UserDetail(
        user=user_summary(*row), financially_eligible=profile.financially_eligible,
        kyc_result=kyc_result(profile, status, attempted_at), kyc_updated_at=attempted_at,
        salary_accounts=accounts, rules=[RuleSummary.model_validate(rule) for rule in rules],
        wallets=[WalletSummary(id=wallet.id, name=wallet.name, category=wallet.category, color=wallet.color,
                               target_kobo=wallet.target_kobo, balance_kobo=balance) for wallet, balance in wallets],
        beneficiaries=[BeneficiarySummary.model_validate(item) for item in beneficiaries],
        executions=executions, outcomes=[OutcomeSummary.model_validate(item) for item in outcomes],
    )
