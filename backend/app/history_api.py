from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import String, case, cast, literal, select, union_all
from sqlalchemy.orm import aliased

from .api import Database, User
from .ledger import account_balance
from .ledger_models import BeneficiaryPayout, LedgerAccount, LedgerMovement, SalaryCredit, SplitOutcome, SplitRun

router = APIRouter(prefix="/api/v1", tags=["ledger history"])


class HistoryEntry(BaseModel):
    id: UUID
    name: str
    date: datetime
    amount_kobo: int
    destination_type: Literal["salary", "wallet", "beneficiary"]
    status: Literal["posted", "awaiting_payout_integration", "skipped", "payout_queued", "payout_pending",
                    "payout_succeeded", "payout_failed", "payout_reversed"]
    reference: str | None = None
    note: str | None = None


@router.get("/salary-balance")
def salary_balance(user: User, session: Database):
    account = session.scalar(select(LedgerAccount.id).where(
        LedgerAccount.owner_id == user.id, LedgerAccount.kind == "salary",
    ))
    return {"currency": "NGN", "balance_kobo": account_balance(session, account) if account else 0}


@router.get("/transaction-history", response_model=list[HistoryEntry])
def transaction_history(user: User, session: Database):
    debit = aliased(LedgerAccount)
    postings = (
        select(
            LedgerMovement.id,
            case(
                (SplitOutcome.rule_name.is_not(None), SplitOutcome.rule_name),
                (LedgerMovement.kind == "reversal", "Ledger reversal"),
                else_="Salary credit",
            ).label("name"),
            LedgerMovement.posted_at.label("date"), LedgerMovement.amount_kobo,
            case(
                (LedgerMovement.kind == "wallet_allocation", "wallet"),
                (LedgerMovement.kind == "payout_reserve", "beneficiary"),
                (debit.kind == "wallet", "wallet"),
                (debit.kind == "payout", "beneficiary"),
                else_="salary",
            ).label("destination_type"),
            case((BeneficiaryPayout.status.is_not(None), literal("payout_") + BeneficiaryPayout.status),
                 else_="posted").label("status"),
            case((BeneficiaryPayout.outcome_id.is_not(None), literal("paysplit-payout-") + cast(BeneficiaryPayout.outcome_id, String)),
                 else_=SalaryCredit.reference).label("reference"),
            literal(None, String).label("note"),
        )
        .join(debit, debit.id == LedgerMovement.debit_account_id)
        .outerjoin(SalaryCredit, SalaryCredit.movement_id == LedgerMovement.id)
        .outerjoin(SplitOutcome, SplitOutcome.movement_id == LedgerMovement.id)
        .outerjoin(BeneficiaryPayout, BeneficiaryPayout.outcome_id == SplitOutcome.id)
        .where(LedgerMovement.owner_id == user.id)
    )
    outcomes = (
        select(
            SplitOutcome.id, SplitOutcome.rule_name, SplitRun.created_at, SplitOutcome.allocated_kobo,
            SplitOutcome.destination_type,
            case((SplitOutcome.status == "beneficiary_simulated", "awaiting_payout_integration"), else_="skipped"),
            literal(None, String), SplitOutcome.skip_reason,
        )
        .join(SplitRun, SplitRun.id == SplitOutcome.run_id)
        .where(SplitOutcome.owner_id == user.id, SplitOutcome.movement_id.is_(None))
    )
    history = union_all(postings, outcomes).subquery()
    rows = session.execute(select(history).order_by(history.c.date.desc(), history.c.id.desc())).mappings()
    return [HistoryEntry.model_validate(row) for row in rows]
