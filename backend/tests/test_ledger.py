from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Barrier
from uuid import UUID

import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app import ledger
from app.ledger import ExecutionError, account_balance, entries, record_confirmed_salary, reverse_movement
from app.ledger_models import LedgerMovement, SalaryCredit, SplitOutcome, SplitRun
from app.models import Profile, SplitRule
from test_split_rules import BENEFICIARIES, BENEFICIARY, RULES, create, rule, wallet
from test_wallets import ME, WALLETS, bearer

RUNS = "/api/v1/split-runs"
SALARY = "/api/v1/salary-credits"
CYCLE = date(2026, 12, 1)
ALICE = bearer()
BOB = bearer("bob-token")


@pytest.fixture
def scenario(postgres_ledger_client, users):
    client = postgres_ledger_client
    engine = client.app.state.engine
    owner = users["alice-token"]
    assert client.get(ME, headers=ALICE).status_code == 200
    return client, engine, owner


def enable(engine, owner, rules, eligible=True):
    with Session(engine) as session, session.begin():
        session.get_one(Profile, owner).financially_eligible = eligible
        for item in rules:
            session.get_one(SplitRule, UUID(item["id"])).status = "active"


def confirm(engine, owner, amount=60_000_000, reference=None, cycle=CYCLE, automatic=True):
    with Session(engine) as session, session.begin():
        credit, run, message = record_confirmed_salary(
            session, owner, reference or str(owner), cycle, amount, automatic=automatic,
        )
        return credit.id, run.id if run else None, message


def run(client, cycle=CYCLE, headers=ALICE):
    return client.post(RUNS, headers=headers, json={"pay_cycle": cycle.isoformat()})


def read_movements(engine, owner):
    with Session(engine) as session:
        return session.scalars(select(LedgerMovement).where(LedgerMovement.owner_id == owner)).all()


def test_confirmed_salary_posts_wallets_and_records_beneficiary_simulation(scenario):
    client, engine, owner = scenario
    wallets = [wallet(client) for _ in range(3)]
    beneficiary = create(client, BENEFICIARIES, BENEFICIARY)["id"]
    rules = [
        rule(client, priority=1, wallet_id=wallets[0], percentage_bps=1_000),
        rule(client, priority=2, wallet_id=wallets[1], fixed_kobo=10_000_000),
        rule(client, priority=3, wallet_id=wallets[2], fixed_kobo=5_000_000),
        rule(client, priority=4, beneficiary_id=beneficiary, fixed_kobo=20_000_000),
    ]
    enable(engine, owner, rules)
    _, run_id, message = confirm(engine, owner)
    assert message is None
    result = client.get(f"{RUNS}/{run_id}", headers=ALICE).json()
    assert result["trigger"] == "automatic"
    assert result["salary_kobo"] == 60_000_000
    assert result["allocated_kobo"] == 41_000_000
    assert result["wallet_allocated_kobo"] == 21_000_000
    assert result["simulated_beneficiary_kobo"] == 20_000_000
    assert result["remaining_kobo"] == 19_000_000
    assert [row["allocated_kobo"] for row in result["outcomes"]] == [6_000_000, 10_000_000, 5_000_000, 20_000_000]
    assert result["outcomes"][-1]["movement_id"] is None
    assert result["outcomes"][-1]["status"] == "beneficiary_simulated"
    assert run(client).json() == result
    assert {item["id"]: item["balance_kobo"] for item in client.get(WALLETS, headers=ALICE).json()} == dict(zip(wallets, [6_000_000, 10_000_000, 5_000_000]))

    with Session(engine) as session:
        movements = read_movements(engine, owner)
        assert len(movements) == 4
        salary_movement = next(row for row in movements if row.kind == "salary_credit")
        assert account_balance(session, salary_movement.credit_account_id) == 39_000_000
        for movement in movements:
            rows = session.execute(select(entries.c.side, entries.c.amount_kobo).where(
                entries.c.account_id.in_([movement.debit_account_id, movement.credit_account_id]),
                entries.c.movement_id == movement.id,
            )).all()
            assert dict(rows) == {"debit": movement.amount_kobo, "credit": movement.amount_kobo}


def test_update_wallet_preserves_posted_balance_and_history(scenario):
    client, engine, owner = scenario
    wallet_id = wallet(client)
    saved = rule(client, wallet_id=wallet_id, fixed_kobo=50_000)
    enable(engine, owner, [saved])
    _, run_id, message = confirm(engine, owner)
    assert run_id and message is None
    original, = client.get(WALLETS, headers=ALICE).json()
    history = client.get("/api/v1/transaction-history", headers=ALICE).json()
    assert original["balance_kobo"] == 50_000
    assert len(history) == 2

    fields = {"name": "  Holiday fund  ", "category": "Vacation", "target_kobo": 75_050, "color": "Purple"}
    response = client.put(f"{WALLETS}/{wallet_id}", headers=ALICE, json=fields)
    assert response.status_code == 200
    updated = {**original, **fields, "name": "Holiday fund"}
    assert response.json() == updated

    response = client.put(f"{WALLETS}/{wallet_id}", headers=ALICE, json={**fields, "target_kobo": None})
    assert response.status_code == 200
    updated["target_kobo"] = None
    assert response.json() == updated
    assert client.get(WALLETS, headers=ALICE).json() == [updated]
    assert client.get("/api/v1/transaction-history", headers=ALICE).json() == history


def test_duplicate_references_and_pay_cycles(scenario, users):
    client, engine, owner = scenario
    credit_id, _, _ = confirm(engine, owner, automatic=False)
    assert confirm(engine, owner, automatic=False)[0] == credit_id
    with pytest.raises(ExecutionError, match="pay cycle"):
        confirm(engine, owner, reference="new-" + str(owner), automatic=False)
    with pytest.raises(ExecutionError, match="reference"):
        confirm(engine, owner, amount=1, automatic=False)
    assert client.get(ME, headers=BOB).status_code == 200
    other = users["bob-token"]
    with pytest.raises(ExecutionError, match="reference"):
        confirm(engine, other, reference=str(owner), automatic=False)
    assert confirm(engine, other, automatic=False)[0] != credit_id
    assert len(read_movements(engine, owner)) == 1


def test_concurrent_auto_retry_and_run_now_use_one_credit_and_one_run(scenario):
    client, engine, owner = scenario
    saved = rule(client, wallet_id=wallet(client), fixed_kobo=100)
    enable(engine, owner, [saved])
    credit_id, _, _ = confirm(engine, owner, automatic=False)
    barrier = Barrier(6)

    def trigger(index):
        barrier.wait(timeout=10)
        if index % 2:
            response = run(client)
            assert response.status_code == 200, response.text
            return UUID(response.json()["id"])
        duplicate_credit, run_id, _ = confirm(engine, owner)
        assert duplicate_credit == credit_id
        return run_id

    with ThreadPoolExecutor(max_workers=6) as pool:
        ids = list(pool.map(trigger, range(6)))
    assert len(set(ids)) == 1 and ids[0] is not None
    assert len(read_movements(engine, owner)) == 2
    with Session(engine) as session:
        assert session.scalar(select(func.count()).select_from(SalaryCredit).where(SalaryCredit.owner_id == owner)) == 1
        assert session.scalar(select(func.count()).select_from(SplitRun).where(SplitRun.owner_id == owner)) == 1
        assert session.scalar(select(func.count()).select_from(SplitOutcome).where(SplitOutcome.owner_id == owner)) == 1


def test_eligibility_and_active_rule_gate(scenario):
    client, engine, owner = scenario
    saved = rule(client, wallet_id=wallet(client), fixed_kobo=100)
    assert confirm(engine, owner)[2] == "This profile is not financially eligible to run a split."
    assert run(client).status_code == 403
    enable(engine, owner, [])
    assert run(client).status_code == 409
    assert len(read_movements(engine, owner)) == 1
    enable(engine, owner, [saved])
    assert run(client).json()["trigger"] == "manual"


def test_skips_unfunded_rule_and_keeps_original_salary_for_percentages(scenario):
    client, engine, owner = scenario
    rules = [
        rule(client, priority=1, wallet_id=wallet(client), fixed_kobo=6_000),
        rule(client, priority=2, wallet_id=wallet(client), fixed_kobo=5_000),
        rule(client, priority=2, wallet_id=wallet(client), percentage_bps=3_333),
    ]
    draft = rule(client, priority=1, wallet_id=wallet(client), fixed_kobo=1)
    enable(engine, owner, rules)
    _, run_id, _ = confirm(engine, owner, amount=10_003)
    result = client.get(f"{RUNS}/{run_id}", headers=ALICE).json()
    rows = result["outcomes"]
    assert [row["rule_id"] for row in rows] == [item["id"] for item in rules]
    assert [row["allocated_kobo"] for row in rows] == [6_000, 0, 3_333]
    assert rows[1]["skip_reason"] == "insufficient_funds"
    assert rows[1]["movement_id"] is None
    assert result["remaining_kobo"] == 670
    assert draft["id"] not in [row["rule_id"] for row in rows]


def test_account_isolation_and_no_public_salary_confirmation(scenario, users):
    client, engine, owner = scenario
    saved = rule(client, wallet_id=wallet(client), fixed_kobo=100)
    enable(engine, owner, [saved])
    _, run_id, _ = confirm(engine, owner)
    assert client.get(ME, headers=BOB).status_code == 200
    assert client.get(SALARY, headers=BOB).json() == []
    assert client.get(f"{RUNS}/{run_id}", headers=BOB).status_code == 404
    assert run(client, headers=BOB).status_code == 404
    assert client.post(SALARY, headers=BOB, json={"pay_cycle": CYCLE.isoformat()}).status_code == 405
    movement = read_movements(engine, owner)[0]
    with Session(engine) as session, session.begin(), pytest.raises(ExecutionError, match="not found"):
        reverse_movement(session, users["bob-token"], movement.id)


def test_reversal_appends_offsetting_entries_and_prevents_reprocessing(scenario):
    client, engine, owner = scenario
    saved = rule(client, wallet_id=wallet(client), fixed_kobo=10_000)
    enable(engine, owner, [saved])
    _, run_id, _ = confirm(engine, owner, amount=20_000)
    movements = read_movements(engine, owner)
    salary = next(row for row in movements if row.kind == "salary_credit")
    posting = next(row for row in movements if row.kind == "wallet_allocation")
    with Session(engine) as session, session.begin():
        with pytest.raises(ExecutionError, match="Reverse the wallet"):
            reverse_movement(session, owner, salary.id)
        undo_wallet = reverse_movement(session, owner, posting.id)
        assert undo_wallet.id == reverse_movement(session, owner, posting.id).id
        assert undo_wallet.debit_account_id == posting.credit_account_id
        assert undo_wallet.credit_account_id == posting.debit_account_id
        reverse_movement(session, owner, salary.id)
    with Session(engine) as session:
        assert account_balance(session, salary.credit_account_id) == 0
        assert account_balance(session, posting.credit_account_id) == 0
    assert len(read_movements(engine, owner)) == 4
    assert run(client).json()["id"] == str(run_id)
    assert client.get(SALARY, headers=ALICE).json()[0]["reversed"]

    for mutation in (update(LedgerMovement).values(amount_kobo=1), delete(LedgerMovement)):
        with Session(engine) as session, pytest.raises(DBAPIError, match="immutable"):
            session.execute(mutation.where(LedgerMovement.id == salary.id))


def test_salary_and_wallet_posting_roll_back_together(scenario, monkeypatch):
    client, engine, owner = scenario
    saved = rule(client, wallet_id=wallet(client), fixed_kobo=10)
    enable(engine, owner, [saved])
    original_post = ledger._post

    def fail_after_wallet_post(session, owner_id, debit, credit, amount, kind):
        movement = original_post(session, owner_id, debit, credit, amount, kind)
        if kind == "wallet_allocation":
            raise RuntimeError("fixture failure after posting")
        return movement

    monkeypatch.setattr(ledger, "_post", fail_after_wallet_post)
    with pytest.raises(RuntimeError, match="fixture failure"):
        confirm(engine, owner)
    assert not read_movements(engine, owner)
    assert client.get(SALARY, headers=ALICE).json() == []


def test_customer_edits_return_active_rule_to_draft(scenario):
    client, engine, owner = scenario
    destination = wallet(client)
    saved = rule(client, wallet_id=destination, fixed_kobo=100)
    enable(engine, owner, [saved])
    changed = client.put(RULES + "/" + saved["id"], headers=ALICE, json={
        "name": "Changed allocation", "wallet_id": destination, "priority": 1, "fixed_kobo": 200,
    })
    assert changed.json()["status"] == "draft"
    assert confirm(engine, owner)[2] == "At least one active rule is required to run a split."


def test_concurrent_first_confirmation_is_idempotent(scenario):
    client, engine, owner = scenario
    saved = rule(client, wallet_id=wallet(client), fixed_kobo=250)
    enable(engine, owner, [saved])
    barrier = Barrier(4)

    def deliver(_):
        barrier.wait(timeout=10)
        return confirm(engine, owner)

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(deliver, range(4)))
    assert len(set(results)) == 1
    assert results[0][1] is not None
    assert len(read_movements(engine, owner)) == 2
