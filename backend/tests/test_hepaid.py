import hashlib
import hmac
import json
import os
from time import time
from uuid import UUID, uuid4

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Beneficiary
from conftest import make_client
from test_provider_sandbox import ALICE, BOB, DOJAH_SECRET, NAMES, WIDGET, identity_event, send_event

KEY = "hp_test_sk_fixture"
SECRET = "whsec_fixture"


class Sandbox:
    def __init__(self, owner):
        self.owner = owner
        self.product = str(uuid4())
        self.account = str(uuid4())
        self.credit = str(uuid4())
        self.reference = f"paysplit-salary-{owner}"
        self.number = f"{uuid4().int % 10**10:010d}"
        self.account_creates = 0
        self.transfer_creates = 0
        self.transfer_result = None
        self.confirmed = False
        self.deposit = {
            "id": self.credit, "mode": "Test", "status": "Succeeded", "source": "VirtualAccount",
            "currency": "NGN", "reference": f"fixture-{self.credit}", "virtualAccountId": self.account,
            "productId": self.product, "amount": 60_000_000, "amountPaid": 60_000_000,
            "amountRefunded": 0, "fee": 100_000, "paidAt": "2026-12-12T10:00:00+01:00",
        }

    def handle(self, req):
        assert req.headers["Authorization"] == f"Bearer {KEY}"
        assert req.url.host == "hepaid-be-dev-14573850302.europe-west1.run.app"
        path, method = req.url.path, req.method
        data = None
        if path == "/v1/product":
            data = {"mode": "Test", "keyKind": "Secret", "productId": self.product}
        elif path in ("/v1/virtual-accounts", f"/v1/virtual-accounts/{self.reference}"):
            if method == "POST":
                self.account_creates += 1
                assert req.headers["Idempotency-Key"] == self.reference
                body = json.loads(req.content)
                assert body["customer"]["externalId"] == str(self.owner) and body["reference"] == self.reference
            if self.account_creates:
                data = {"mode": "Test", "currency": "NGN", "status": "Active", "id": self.account,
                        "reference": self.reference, "productId": self.product, "accountName": "Fixture",
                        "customer": {"externalId": str(self.owner)},
                        "accounts": [{"accountNumber": self.number, "bankName": "Fixture Bank", "bankCode": "035"}]}
        elif path.endswith("/verify") and method == "POST":
            data = self.deposit if self.confirmed else {**self.deposit, "status": "Pending"}
        elif path.startswith("/v1/transfers/") and method == "GET":
            data = self.transfer_result
        elif path == "/v1/transfers" and method == "POST":
            self.transfer_creates += 1
            body = json.loads(req.content)
            assert req.headers["Idempotency-Key"] == body["reference"]
            assert body["recipient"]["accountNumber"] == "0123456789"
            self.transfer_result = {"id": str(uuid4()), "mode": "Test", "status": "Pending",
                                    "productId": self.product, **body}
            # The gateway accepted the transfer before PaySplit received a response.
            raise httpx.ReadTimeout("fixture timeout", request=req)
        else:
            pytest.fail(f"Unexpected provider route: {method} {path}")
        return httpx.Response(200, json={"success": True, "data": data}) if data else httpx.Response(404)


@pytest.fixture
def hepaid_app(auth_http, users):
    database = os.getenv("TEST_DATABASE_URL")
    if not database:
        pytest.skip("Requires disposable PostgreSQL at Alembic head")
    app = make_client(
        auth_http, database, dojah_sandbox_app_id="fixture-app", dojah_sandbox_public_key="fixture-public",
        dojah_sandbox_widget_id=WIDGET, dojah_webhook_secret=DOJAH_SECRET, salary_payment_provider="hepaid",
        hepaid_secret_key=KEY, hepaid_webhook_secret=SECRET, hepaid_sandbox_bvn="22222222222",
        hepaid_recipient_encryption_key=Fernet.generate_key().decode(),
    )
    sandbox = Sandbox(users["alice-token"])
    with TestClient(app) as api, httpx.Client(transport=httpx.MockTransport(sandbox.handle)) as provider:
        app.state.provider_client = provider
        yield api, sandbox


def verify_profile(api):
    assert api.post("/api/v1/salary-account", headers=ALICE, json=NAMES).status_code == 403
    assert send_event(api, "dojah", identity_event(api)).status_code == 200


def provision(api):
    response = api.post("/api/v1/salary-account", headers=ALICE, json=NAMES)
    assert response.status_code == 200, response.text
    return response.json()


def webhook(api, kind, data, *, signed=True):
    body = json.dumps({"mode": "Test", "type": kind, "data": data}).encode()
    stamp = str(int(time()))
    digest = hmac.new(SECRET.encode(), stamp.encode() + b"." + body + (b"" if signed else b" "), hashlib.sha256).hexdigest()
    return api.post("/api/v1/webhooks/hepaid", content=body, headers={"HePaid-Signature": f"t={stamp},v1={digest}"})


def test_hepaid_salary_setup_reuses_provider_account(hepaid_app):
    api, sandbox = hepaid_app
    verify_profile(api)
    assert api.get("/api/v1/salary-account", headers=ALICE).json()["financially_eligible"]
    ready = provision(api)
    assert ready["provider"] == "hepaid" and ready["account"]["account_number"] == sandbox.number
    assert provision(api) == ready
    assert api.get("/api/v1/salary-account", headers=ALICE).json() == ready
    assert api.get("/api/v1/salary-account", headers=BOB).json()["account"] is None
    assert sandbox.account_creates == 1


@pytest.mark.parametrize("terminal", ["Succeeded", "Failed", "Reversed"])
def test_hepaid_confirmed_deposit_and_payout_retry(hepaid_app, terminal):
    api, sandbox = hepaid_app
    verify_profile(api)
    provision(api)
    beneficiary = api.post("/api/v1/beneficiaries", headers=ALICE, json={
        "name": "Test Recipient", "category": "Personal", "bank_name": "Fixture",
        "account_number": "0123456789", "bank_code": "058",
    }).json()
    assert beneficiary["payout_ready"] and "account_number" not in beneficiary
    with Session(api.app.state.engine) as s:
        value = s.get_one(Beneficiary, UUID(beneficiary["id"])).payout_destination
        assert b"0123456789" not in value
    rule = api.post("/api/v1/split-rules", headers=ALICE, json={
        "name": "Test Payout", "beneficiary_id": beneficiary["id"], "priority": 1, "fixed_kobo": 10_000_000,
    }).json()
    assert api.put(f"/api/v1/split-rules/{rule['id']}/status", headers=ALICE, json={"status": "active"}).status_code == 200
    data = {"transaction": sandbox.deposit, "virtualAccount": {"id": sandbox.account}}
    assert webhook(api, "virtual_account.credited", data, signed=False).status_code == 401
    assert webhook(api, "virtual_account.credited", {**data, "virtualAccount": {"id": str(uuid4())}}).status_code == 422
    assert webhook(api, "virtual_account.credited", data).status_code == 422
    assert api.get("/api/v1/salary-credits", headers=ALICE).json() == []
    assert sandbox.transfer_creates == 0

    sandbox.confirmed = True
    first = webhook(api, "virtual_account.credited", data)
    assert first.status_code == 200, first.text
    assert sandbox.transfer_creates == 1
    run_id = first.json()["run_id"]
    assert webhook(api, "virtual_account.credited", data).json() == first.json()
    run = f"/api/v1/split-runs/{run_id}"
    assert api.get(run, headers=ALICE).json()["outcomes"][0]["payout_status"] == "pending"
    assert api.post(run + "/reconcile", headers=BOB).status_code == 404
    if terminal == "Reversed":
        sandbox.transfer_result["status"] = "Succeeded"
        assert api.post(run + "/reconcile", headers=ALICE).json()["outcomes"][0]["payout_status"] == "succeeded"
    sandbox.transfer_result["status"] = terminal
    assert webhook(api, "transfer." + terminal.lower(), sandbox.transfer_result).status_code == 200
    for _ in range(2):
        assert api.post(run + "/reconcile", headers=ALICE).json()["outcomes"][0]["payout_status"] == terminal.lower()
    assert sandbox.transfer_creates == 1
    credits = api.get("/api/v1/salary-credits", headers=ALICE).json()
    assert len(credits) == 1 and credits[0]["run_id"] == run_id and credits[0]["salary_kobo"] == 59_900_000
    balance = api.get("/api/v1/salary-balance", headers=ALICE).json()["balance_kobo"]
    assert balance == (49_900_000 if terminal == "Succeeded" else 59_900_000)
    history = api.get("/api/v1/transaction-history", headers=ALICE).json()
    assert sum(row["status"] == "payout_" + terminal.lower() for row in history) == 1
    assert sum(row["name"] == "Ledger reversal" for row in history) == (terminal != "Succeeded")
