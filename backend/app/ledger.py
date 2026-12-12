from datetime import date
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, String, Uuid, case, column, func, select, table
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .allocation import allocate
from .ledger_models import BeneficiaryPayout, LedgerAccount, LedgerMovement, SalaryCredit, SplitOutcome, SplitRun
from .models import MAX_TARGET_KOBO, SCHEMA, Beneficiary, Profile, SplitRule, Wallet
from .notifications import record_notification
from .provider_models import HePaidSalaryAccount

entries = table(
    "ledger_entries",
    column("movement_id", Uuid),
    column("account_id", Uuid),
    column("side", String),
    column("amount_kobo", BigInteger),
    schema=SCHEMA,
)


class ExecutionError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status


def _lock_profile(session: Session, owner_id: UUID) -> Profile:
    profile = session.scalar(
        select(Profile).where(Profile.id == owner_id).with_for_update()
        .execution_options(populate_existing=True)
    )
    if profile is None:
        raise ExecutionError(404, "Profile not found.")
    return profile


def _account(session: Session, owner_id: UUID, kind: str, wallet_id: UUID | None = None) -> LedgerAccount:
    account = session.scalar(select(LedgerAccount).where(
        LedgerAccount.owner_id == owner_id, LedgerAccount.kind == kind, LedgerAccount.wallet_id == wallet_id
    ))
    if account is None:
        account = LedgerAccount(owner_id=owner_id, kind=kind, wallet_id=wallet_id)
        session.add(account)
        session.flush()
    return account


def _signed_kobo():
    return case((entries.c.side == "credit", entries.c.amount_kobo), else_=-entries.c.amount_kobo)


def account_balance(session: Session, account_id: UUID) -> int:
    return int(session.scalar(select(func.coalesce(func.sum(_signed_kobo()), 0)).where(entries.c.account_id == account_id)))


def wallet_balance_expression():
    return (
        select(func.coalesce(func.sum(_signed_kobo()), 0))
        .select_from(LedgerAccount)
        .join(entries, entries.c.account_id == LedgerAccount.id)
        .where(LedgerAccount.owner_id == Wallet.owner_id, LedgerAccount.wallet_id == Wallet.id)
        .correlate(Wallet)
        .scalar_subquery()
    )


def _post(session: Session, owner_id: UUID, debit: UUID, credit: UUID, amount: int, kind: str, reversal_of: UUID | None = None) -> LedgerMovement:
    movement = LedgerMovement(
        owner_id=owner_id, debit_account_id=debit, credit_account_id=credit, amount_kobo=amount,
        kind=kind, reversal_of_id=reversal_of,
    )
    session.add(movement)
    session.flush()
    return movement


def _reversal(session: Session, movement_id: UUID) -> LedgerMovement | None:
    return session.scalar(select(LedgerMovement).where(LedgerMovement.reversal_of_id == movement_id))


def execute_split(session: Session, owner_id: UUID, pay_cycle: date, trigger: str = "manual") -> SplitRun:
    """Post a run once. The caller commits the entire transaction."""
    profile = _lock_profile(session, owner_id)
    credit = session.scalar(select(SalaryCredit).where(
        SalaryCredit.owner_id == owner_id, SalaryCredit.pay_cycle == pay_cycle,
    ))
    if credit is None:
        raise ExecutionError(404, "No confirmed salary credit for this pay cycle.")
    existing = session.scalar(select(SplitRun).where(SplitRun.salary_credit_id == credit.id))
    if existing is not None:
        return existing
    if not profile.financially_eligible:
        raise ExecutionError(403, "This profile is not financially eligible to run a split.")
    source = session.get_one(LedgerMovement, credit.movement_id)
    if _reversal(session, source.id):
        raise ExecutionError(409, "The salary credit has been reversed.")

    rules = session.scalars(select(SplitRule).where(
        SplitRule.owner_id == owner_id, SplitRule.status == "active",
    ).order_by(SplitRule.priority, SplitRule.creation_order).with_for_update()).all()
    if not rules:
        raise ExecutionError(409, "At least one active rule is required to run a split.")

    hepaid_account = session.get(HePaidSalaryAccount, owner_id) if credit.reference.startswith("hepaid:") else None
    destinations = {}
    if hepaid_account is not None:
        destinations = dict(session.execute(select(Beneficiary.id, Beneficiary.payout_destination).where(
            Beneficiary.owner_id == owner_id, Beneficiary.payout_destination.is_not(None),
        )).all())
    unavailable = {rule.id for rule in rules
                   if hepaid_account is not None and rule.beneficiary_id is not None and rule.beneficiary_id not in destinations}
    funded = allocate(source.amount_kobo, (rule for rule in rules if rule.id not in unavailable),
                      max(0, account_balance(session, source.credit_account_id)))
    planned_by_rule = {row.rule.id: row for row in funded}
    planned = [allocate(source.amount_kobo, [rule], 0)[0] if rule.id in unavailable else planned_by_rule[rule.id]
               for rule in rules]
    wallet_total = sum(row.projected_kobo for row in planned if row.rule.wallet_id is not None)
    simulated_total = sum(row.projected_kobo for row in planned if row.rule.beneficiary_id is not None)
    run = SplitRun(
        owner_id=owner_id, salary_credit_id=credit.id, trigger=trigger, salary_kobo=source.amount_kobo,
        wallet_allocated_kobo=wallet_total, simulated_beneficiary_kobo=simulated_total,
        remaining_kobo=source.amount_kobo - wallet_total - simulated_total,
    )
    session.add(run)
    session.flush()

    for position, row in enumerate(planned, 1):
        rule = row.rule
        outcome_id = uuid4()
        movement = None
        skip_reason = None
        if row.projected_kobo == 0:
            status = "skipped"
            skip_reason = "rounds_to_zero" if row.requested_kobo == 0 else (
                "recipient_required" if rule.id in unavailable else "insufficient_funds"
            )
        elif rule.wallet_id is not None:
            wallet = _account(session, owner_id, "wallet", rule.wallet_id)
            movement = _post(session, owner_id, source.credit_account_id, wallet.id, row.projected_kobo, "wallet_allocation")
            status = "wallet_posted"
        elif hepaid_account is not None:
            payout = _account(session, owner_id, "payout")
            movement = _post(session, owner_id, source.credit_account_id, payout.id, row.projected_kobo, "payout_reserve")
            status = "beneficiary_queued"
        else:
            status = "beneficiary_simulated"

        session.add(SplitOutcome(
            id=outcome_id, owner_id=owner_id, run_id=run.id, rule_id=rule.id, rule_name=rule.name,
            destination_type="wallet" if rule.wallet_id is not None else "beneficiary",
            destination_id=rule.wallet_id or rule.beneficiary_id, priority=rule.priority, position=position,
            requested_kobo=row.requested_kobo, allocated_kobo=row.projected_kobo,
            status=status, skip_reason=skip_reason, movement_id=movement.id if movement is not None else None,
        ))
        if status == "beneficiary_queued":
            session.flush()
            session.add(BeneficiaryPayout(outcome_id=outcome_id, owner_id=owner_id, product_id=hepaid_account.product_id,
                                          destination=destinations[rule.beneficiary_id]))
    session.flush()
    title = "Simulated salary split completed" if credit.reference.startswith(("demo:", "admin:")) else "Salary split completed"
    record_notification(session, owner_id, "split_completed", run.id, title,
                        "Your salary split finished. View your history for postings and any skipped or pending allocations.")
    return run


def record_confirmed_salary(
    session: Session, owner_id: UUID, reference: str, pay_cycle: date, amount_kobo: int, *,
    automatic: bool = True, recorded_by: UUID | None = None,
) -> tuple[SalaryCredit, SplitRun | None, str | None]:
    """Internal confirmation path shared by provider webhooks and admin test pay-ins.

    `recorded_by` attributes a manually recorded test credit to the acting administrator.
    Provider-confirmed credits leave it empty.
    """
    reference = reference.strip()
    if not reference or len(reference) > 120 or "\x00" in reference:
        raise ExecutionError(422, "Supply a valid salary reference.")
    if type(amount_kobo) is not int or not 1 <= amount_kobo <= MAX_TARGET_KOBO or pay_cycle.day != 1:
        raise ExecutionError(422, "Supply a month-start pay cycle and a positive integer amount in kobo.")

    _lock_profile(session, owner_id)
    credit = session.scalar(select(SalaryCredit).where(SalaryCredit.reference == reference))
    if credit is not None:
        if credit.owner_id != owner_id or credit.pay_cycle != pay_cycle or session.get_one(LedgerMovement, credit.movement_id).amount_kobo != amount_kobo:
            raise ExecutionError(409, "This salary reference is already recorded.")
    elif session.scalar(select(SalaryCredit.id).where(
        SalaryCredit.owner_id == owner_id, SalaryCredit.pay_cycle == pay_cycle,
    )) is not None:
        raise ExecutionError(409, "A salary credit is already recorded for this pay cycle.")
    else:
        try:
            with session.begin_nested():
                clearing = _account(session, owner_id, "clearing")
                salary = _account(session, owner_id, "salary")
                movement = _post(session, owner_id, clearing.id, salary.id, amount_kobo, "salary_credit")
                credit = SalaryCredit(
                    owner_id=owner_id, reference=reference, pay_cycle=pay_cycle, movement_id=movement.id,
                    recorded_by=recorded_by,
                )
                session.add(credit)
                session.flush()
        except IntegrityError as exc:
            constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
            if constraint in {"salary_credit_reference_key", "salary_credit_owner_cycle_key"}:
                raise ExecutionError(409, "This salary reference or pay cycle is already recorded.") from exc
            raise

    if not automatic:
        return credit, None, None
    try:
        return credit, execute_split(session, owner_id, pay_cycle, "automatic"), None
    except ExecutionError as exc:
        if exc.status not in {403, 409}:
            raise
        return credit, None, str(exc)


def reverse_movement(session: Session, owner_id: UUID, movement_id: UUID, *, provider_release: bool = False) -> LedgerMovement:
    """Post the inverse movement and retain the original journal entry."""
    _lock_profile(session, owner_id)
    original = session.scalar(select(LedgerMovement).where(
        LedgerMovement.id == movement_id, LedgerMovement.owner_id == owner_id,
    ))
    if original is None:
        raise ExecutionError(404, "Ledger movement not found.")
    if original.kind == "reversal":
        raise ExecutionError(409, "Select an original movement to reverse.")
    if original.kind == "payout_reserve" and not provider_release:
        raise ExecutionError(409, "A payout reserve requires a confirmed provider failure or reversal.")
    existing = _reversal(session, original.id)
    if existing is not None:
        return existing

    if original.kind == "salary_credit":
        postings = session.scalars(
            select(SplitOutcome.movement_id).join(SplitRun, SplitOutcome.run_id == SplitRun.id)
            .join(SalaryCredit, SplitRun.salary_credit_id == SalaryCredit.id)
            .where(SalaryCredit.movement_id == original.id, SplitOutcome.movement_id.is_not(None))
        )
        if any(_reversal(session, movement_id) is None for movement_id in postings):
            raise ExecutionError(409, "Reverse the wallet allocations and release any payout reserves before reversing this salary credit.")
    if account_balance(session, original.credit_account_id) < original.amount_kobo:
        raise ExecutionError(409, "Insufficient posted balance to reverse this movement.")
    return _post(
        session, owner_id, original.credit_account_id, original.debit_account_id,
        original.amount_kobo, "reversal", original.id,
    )
