import os
from datetime import date
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.ledger import record_confirmed_salary
from app.models import Beneficiary, Profile, SplitRule, Wallet
from app.provider_models import HePaidSalaryAccount, IdentityAttempt, SalaryAccount
from conftest import make_client

ADMIN = {"Authorization": "Bearer alice-token"}
CUSTOMER = {"Authorization": "Bearer bob-token"}


def test_admin_get_routes_reject_ordinary_users(auth_http, users):
    app = make_client(auth_http, admin_user_ids=str(users["alice-token"]))
    paths = ("me", "users", f"users/{users['bob-token']}", "executions")
    with TestClient(app) as api:
        for path in paths:
            url = "/api/v1/admin/" + path
            assert api.get(url).status_code == 401
            assert api.get(url, headers={**CUSTOMER, "X-Role": "admin", "X-User-Id": str(users["alice-token"])}).status_code == 403
        assert api.get("/api/v1/admin/me", headers=ADMIN).json() == {"role": "admin"}
        assert api.get("/api/v1/admin/me", headers=ADMIN).headers["Cache-Control"] == "no-store"
        assert api.post("/api/v1/admin/users", headers=ADMIN, json={}).status_code == 405
    with TestClient(make_client(auth_http, admin_user_ids="")) as api:
        assert api.get("/api/v1/admin/me", headers=ADMIN).status_code == 403


def test_admin_directory_and_masked_ledger_detail(auth_http, users):
    database = os.getenv("TEST_DATABASE_URL")
    if not database:
        pytest.skip("Set TEST_DATABASE_URL to a migrated disposable PostgreSQL database")
    admin = users["alice-token"]
    customer = users["bob-token"]
    other = uuid4()
    wallet_id = uuid4()
    account_number = f"{uuid4().int % 10**10:010d}"
    other_number = f"{(int(account_number) + 1) % 10**10:010d}"
    provider_reference = "private-provider-" + str(uuid4())
    identity_reference = "kyc-" + uuid4().hex
    app = make_client(auth_http, database, admin_user_ids=str(admin))
    with TestClient(app) as api, Session(app.state.engine) as session:
        session.add_all([
            Profile(id=customer, financially_eligible=True, notification_email="customer-private@example.test"),
            Profile(id=other),
        ])
        session.flush()
        session.add_all([
            Wallet(id=wallet_id, owner_id=customer, name="Savings", category="Savings"),
            Beneficiary(owner_id=customer, name="Recipient", category="Bills", bank_name="Fixture Bank",
                        account_last_four="2020", payout_destination=b"private destination"),
            IdentityAttempt(reference=identity_reference, owner_id=customer, widget_id="private widget", status="verified"),
            IdentityAttempt(reference=uuid4().hex, owner_id=other, widget_id="private widget", status="pending"),
            HePaidSalaryAccount(owner_id=customer, provider_id=uuid4(), product_id=uuid4(), reference=provider_reference,
                                account_number=account_number, bank_name="Fixture Bank", account_name="Private Account Name"),
            SalaryAccount(owner_id=customer, status="ready", provider_id=str(uuid4().int)[:25],
                          customer_code="private-customer-" + str(uuid4()), account_number=other_number,
                          bank_name="Other Fixture Bank", account_name="Private Account Name"),
        ])
        session.flush()
        session.add(SplitRule(owner_id=customer, wallet_id=wallet_id, name="Savings allocation",
                              priority=1, fixed_kobo=6_000_000, status="active"))
        session.flush()
        credit, run, error = record_confirmed_salary(session, customer, "private-deposit-" + str(uuid4()),
                                                      date(2026, 12, 1), 60_000_000)
        assert error is None
        session.commit()
        directory = api.get("/api/v1/admin/users", headers=ADMIN)
        assert directory.status_code == 200, directory.text
        registered = {row["id"]: row for row in directory.json()}
        assert registered[str(customer)]["kyc_status"] == "verified"
        assert registered[str(customer)]["salary_kobo"] == 60_000_000
        assert registered[str(other)]["kyc_status"] == "pending"
        response = api.get(f"/api/v1/admin/users/{customer}", headers=ADMIN)
        assert response.status_code == 200, response.text
        detail = response.json()
        assert detail["user"]["masked_email"] == "c•••@e•••"
        assert detail["kyc_result"] == "Verified" and detail["financially_eligible"]
        assert detail["salary_accounts"] == [
            {"provider": "hepaid", "status": "ready", "bank_name": "Fixture Bank", "account_last_four": account_number[-4:]},
            {"provider": "paystack", "status": "ready", "bank_name": "Other Fixture Bank", "account_last_four": other_number[-4:]},
        ]
        assert detail["rules"][0]["name"] == "Savings allocation"
        assert detail["wallets"][0]["balance_kobo"] == 6_000_000
        assert detail["beneficiaries"][0]["account_last_four"] == "2020"
        assert detail["executions"][0]["id"] == str(run.id)
        assert detail["outcomes"][0]["status"] == "wallet_posted"
        history = api.get("/api/v1/admin/executions", headers=ADMIN).json()
        assert any(row["id"] == str(run.id) for row in history["executions"])
        for private in (account_number, other_number, "customer-private@example.test", provider_reference,
                        identity_reference, "private widget", "Private Account Name", "private destination", credit.reference):
            assert private not in directory.text and private not in response.text
        assert api.get(f"/api/v1/admin/users/{uuid4()}", headers=ADMIN).status_code == 404
