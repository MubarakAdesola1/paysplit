from datetime import UTC, date, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import func, or_, select, true
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, aliased

from .api import Database, Name, User
from .execution_api import RunRead, read_run
from .ledger import ExecutionError, record_confirmed_salary, wallet_balance_expression
from .ledger_models import BeneficiaryPayout, LedgerMovement, SalaryCredit, SplitOutcome, SplitRun
from .models import MAX_TARGET_KOBO, AdminAuditEvent, AdminProfile, Beneficiary, Profile, SplitRule, Wallet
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
    expected_salary_kobo: int | None


class PayInRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amount_kobo: Annotated[int, Field(strict=True, ge=1, le=MAX_TARGET_KOBO)]
    pay_cycle: date | None = None

    @field_validator("pay_cycle")
    @classmethod
    def validate_cycle(cls, value: date | None) -> date | None:
        if value is not None and value.day != 1:
            raise ValueError("Use the first day of the pay-cycle month.")
        return value


class PayInSummary(BaseModel):
    id: UUID
    reference: str
    pay_cycle: date
    amount_kobo: int
    posted_at: datetime
    reversed: bool
    run_id: UUID | None
    recorded_by: UUID | None
    split_status: str
    test_payin: bool


class PayInResult(PayInSummary):
    run: RunRead | None
    run_error: str | None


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
    simulated: bool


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
    salary_simulation_enabled: bool
    kyc_result: str
    kyc_updated_at: datetime | None
    salary_accounts: list[SalaryAccountSummary]
    rules: list[RuleSummary]
    wallets: list[WalletSummary]
    beneficiaries: list[BeneficiarySummary]
    executions: list[ExecutionSummary]
    outcomes: list[OutcomeSummary]
    payins: list[PayInSummary]


class ExecutionHistory(BaseModel):
    total_salary_kobo: int
    executions: list[ExecutionSummary]
    payins: list[PayInSummary]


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
                       kyc_status=status, salary_kobo=salary_kobo,
                       expected_salary_kobo=profile.expected_salary_kobo)


def payin_rows(session: Database, owner_id: UUID | None = None) -> list[PayInSummary]:
    reversal = aliased(LedgerMovement)
    query = select(
        SalaryCredit.id, SalaryCredit.reference, SalaryCredit.pay_cycle, LedgerMovement.amount_kobo,
        LedgerMovement.posted_at, reversal.id.label("reversal_id"), SplitRun.id.label("run_id"),
        SalaryCredit.recorded_by,
    ).join(LedgerMovement, LedgerMovement.id == SalaryCredit.movement_id).outerjoin(
        reversal, reversal.reversal_of_id == LedgerMovement.id,
    ).outerjoin(SplitRun, SplitRun.salary_credit_id == SalaryCredit.id).where(or_(
        SalaryCredit.reference.startswith("admin:"), SalaryCredit.reference.startswith("demo:"),
    ))
    if owner_id is not None:
        query = query.where(SalaryCredit.owner_id == owner_id)
    rows = []
    for row in session.execute(query.order_by(
        SalaryCredit.pay_cycle.desc(), LedgerMovement.posted_at.desc(), SalaryCredit.id,
    )).mappings():
        status = "reversed" if row["reversal_id"] is not None else "completed" if row["run_id"] else "not_run"
        rows.append(PayInSummary(
            id=row["id"], reference=row["reference"], pay_cycle=row["pay_cycle"],
            amount_kobo=row["amount_kobo"], posted_at=row["posted_at"], reversed=row["reversal_id"] is not None,
            run_id=row["run_id"], recorded_by=row["recorded_by"], split_status=status,
            test_payin=row["reference"].startswith(("admin:", "demo:")),
        ))
    return rows


def execution_rows(session: Database, owner_id: UUID | None = None) -> list[ExecutionSummary]:
    query = select(
        SplitRun.id, SplitRun.created_at, SalaryCredit.pay_cycle, SplitRun.trigger, SplitRun.salary_kobo, SplitRun.remaining_kobo,
        or_(SalaryCredit.reference.startswith("admin:"), SalaryCredit.reference.startswith("demo:")).label("simulated"),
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
    return ExecutionHistory(
        total_salary_kobo=int(total), executions=execution_rows(session), payins=payin_rows(session),
    )


@router.get("/users/{owner_id}", response_model=UserDetail)
def get_user(owner_id: UUID, request: Request, session: Database) -> UserDetail:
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
        salary_simulation_enabled=request.app.state.settings.salary_simulation_enabled,
        kyc_result=kyc_result(profile, status, attempted_at), kyc_updated_at=attempted_at,
        salary_accounts=accounts, rules=[RuleSummary.model_validate(rule) for rule in rules],
        wallets=[WalletSummary(id=wallet.id, name=wallet.name, category=wallet.category, color=wallet.color,
                               target_kobo=wallet.target_kobo, balance_kobo=balance) for wallet, balance in wallets],
        beneficiaries=[BeneficiarySummary.model_validate(item) for item in beneficiaries],
        executions=executions, outcomes=[OutcomeSummary.model_validate(item) for item in outcomes],
        payins=payin_rows(session, owner_id),
    )


def _current_pay_cycle() -> date:
    """Use the current Africa/Lagos month start."""
    from zoneinfo import ZoneInfo

    now = datetime.now(ZoneInfo("Africa/Lagos"))
    return now.date().replace(day=1)


@router.post("/users/{owner_id}/salary-payins", response_model=PayInResult)
def simulate_salary_payin(
    owner_id: UUID, payload: PayInRequest, request: Request, user: User, session: Database,
) -> PayInResult:
    """Record a test credit and run the same split engine used for confirmed payments."""
    if not request.app.state.settings.salary_simulation_enabled:
        raise HTTPException(404, "Salary simulation is disabled for this deployment")
    profile = session.scalar(select(Profile).where(Profile.id == owner_id).with_for_update())
    if profile is None:
        raise HTTPException(404, "PaySplit user not found.")
    if not profile.financially_eligible:
        raise HTTPException(403, "Only a verified user can receive a simulated salary pay-in.")
    pay_cycle = payload.pay_cycle or _current_pay_cycle()
    reference = f"admin:{owner_id}:{pay_cycle.isoformat()}"
    existing = session.scalar(select(SalaryCredit.id).where(SalaryCredit.reference == reference))
    try:
        credit, run, run_error = record_confirmed_salary(
            session, owner_id, reference, pay_cycle, payload.amount_kobo, recorded_by=user.id,
        )
        if existing is None:
            session.add(AdminAuditEvent(actor_id=user.id, action="salary_payin_recorded"))
        session.commit()
    except ExecutionError as exc:
        session.rollback()
        raise HTTPException(exc.status, str(exc)) from None

    movement = session.get_one(LedgerMovement, credit.movement_id)
    reversal = session.scalar(select(LedgerMovement.id).where(LedgerMovement.reversal_of_id == movement.id))
    status = "reversed" if reversal is not None else "completed" if run is not None else "not_run"
    return PayInResult(
        id=credit.id, reference=credit.reference, pay_cycle=credit.pay_cycle, amount_kobo=movement.amount_kobo,
        posted_at=movement.posted_at, reversed=reversal is not None, run_id=run.id if run else None,
        recorded_by=credit.recorded_by, split_status=status, test_payin=True,
        run=read_run(session, run) if run else None, run_error=run_error,
    )
