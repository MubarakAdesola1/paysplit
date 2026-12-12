from datetime import date, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, field_validator
from sqlalchemy import select
from sqlalchemy.orm import aliased

from .api import Database, User
from .ledger import ExecutionError, execute_split
from .ledger_models import BeneficiaryPayout, LedgerMovement, SalaryCredit, SplitOutcome, SplitRun
from .payouts import payout_reference, reconcile_run

router = APIRouter(prefix="/api/v1", tags=["salary and split runs"])


class SalaryRead(BaseModel):
    pay_cycle: date
    salary_kobo: int
    posted_at: datetime
    reversed: bool
    run_id: UUID | None
    simulated: bool = False


class RunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pay_cycle: date

    @field_validator("pay_cycle")
    @classmethod
    def validate_cycle(cls, value: date) -> date:
        if value.day != 1:
            raise ValueError("Use the first day of the pay-cycle month.")
        return value


class OutcomeRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    rule_id: UUID
    rule_name: str
    destination_type: Literal["wallet", "beneficiary"]
    destination_id: UUID
    priority: int
    requested_kobo: int
    allocated_kobo: int
    status: Literal["wallet_posted", "beneficiary_simulated", "beneficiary_queued", "skipped"]
    skip_reason: str | None
    movement_id: UUID | None
    payout_status: Literal["queued", "pending", "succeeded", "failed", "reversed"] | None = None
    payout_reference: str | None = None


class RunRead(BaseModel):
    id: UUID
    pay_cycle: date
    trigger: Literal["automatic", "manual"]
    salary_kobo: int
    allocated_kobo: int
    wallet_allocated_kobo: int
    simulated_beneficiary_kobo: int
    beneficiary_payout_kobo: int
    remaining_kobo: int
    outcomes: list[OutcomeRead]
    simulated: bool = False


def read_run(session: Database, run: SplitRun) -> RunRead:
    credit = session.get_one(SalaryCredit, run.salary_credit_id)
    rows = session.execute(select(SplitOutcome, BeneficiaryPayout.status).outerjoin(
        BeneficiaryPayout, BeneficiaryPayout.outcome_id == SplitOutcome.id,
    ).where(
        SplitOutcome.run_id == run.id, SplitOutcome.owner_id == run.owner_id,
    ).order_by(SplitOutcome.position)).all()
    payout_total = sum(row.allocated_kobo for row, status in rows if status is not None)
    outcomes = []
    for row, status in rows:
        outcome = OutcomeRead.model_validate(row)
        if status:
            outcome.payout_status = status
            outcome.payout_reference = payout_reference(row.id)
        outcomes.append(outcome)
    return RunRead(
        id=run.id, pay_cycle=credit.pay_cycle, trigger=run.trigger, salary_kobo=run.salary_kobo,
        simulated=credit.reference.startswith(("demo:", "admin:")),
        allocated_kobo=run.wallet_allocated_kobo + run.simulated_beneficiary_kobo,
        wallet_allocated_kobo=run.wallet_allocated_kobo, simulated_beneficiary_kobo=run.simulated_beneficiary_kobo - payout_total,
        beneficiary_payout_kobo=payout_total, remaining_kobo=run.remaining_kobo, outcomes=outcomes,
    )


@router.get("/salary-credits", response_model=list[SalaryRead])
def list_salary_credits(user: User, session: Database):
    reversal = aliased(LedgerMovement)
    query = (
        select(SalaryCredit.pay_cycle, LedgerMovement.amount_kobo, LedgerMovement.posted_at,
               reversal.id, SplitRun.id, SalaryCredit.reference)
        .join(LedgerMovement, LedgerMovement.id == SalaryCredit.movement_id)
        .outerjoin(reversal, reversal.reversal_of_id == LedgerMovement.id)
        .outerjoin(SplitRun, SplitRun.salary_credit_id == SalaryCredit.id)
        .where(SalaryCredit.owner_id == user.id)
        .order_by(SalaryCredit.pay_cycle.desc())
    )
    return [
        SalaryRead(pay_cycle=cycle, salary_kobo=amount, posted_at=posted_at, reversed=reversal_id is not None,
                   run_id=run_id, simulated=reference.startswith(("demo:", "admin:")))
        for cycle, amount, posted_at, reversal_id, run_id, reference in session.execute(query)
    ]


@router.post("/split-runs", response_model=RunRead)
def run_now(payload: RunRequest, request: Request, user: User, session: Database):
    try:
        run = execute_split(session, user.id, payload.pay_cycle)
        session.commit()
        reconcile_run(session, request.app.state.provider_client, request.app.state.settings, user.id, run.id)
        return read_run(session, run)
    except ExecutionError as error:
        raise HTTPException(status_code=error.status, detail=str(error)) from error


@router.get("/split-runs/{run_id}", response_model=RunRead)
def get_run(run_id: UUID, user: User, session: Database):
    run = session.scalar(select(SplitRun).where(SplitRun.id == run_id, SplitRun.owner_id == user.id))
    if run is None:
        raise HTTPException(status_code=404, detail="Split run not found.")
    return read_run(session, run)


@router.post("/split-runs/{run_id}/reconcile", response_model=RunRead)
def reconcile(run_id: UUID, request: Request, user: User, session: Database):
    run = session.scalar(select(SplitRun).where(SplitRun.id == run_id, SplitRun.owner_id == user.id))
    if run is None:
        raise HTTPException(404, "Split run not found.")
    reconcile_run(session, request.app.state.provider_client, request.app.state.settings, user.id, run.id)
    return read_run(session, run)
