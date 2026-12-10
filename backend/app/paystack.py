import re
from dataclasses import dataclass
from datetime import date, datetime
from urllib.parse import quote
from zoneinfo import ZoneInfo

import httpx

from .models import MAX_TARGET_KOBO


class ProviderError(Exception):
    pass


def as_object(value):
    return value if isinstance(value, dict) else {}


def _required_text(value, maximum: int) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > maximum or not value.isprintable():
        raise ProviderError("Paystack returned incomplete test account details.")
    return value


@dataclass(frozen=True)
class Deposit:
    reference: str
    amount: int
    account_number: str
    customer_code: str

    @classmethod
    def from_payload(cls, data: dict):
        authorization = as_object(data.get("authorization"))
        account = authorization.get("receiver_bank_account_number")
        code = as_object(data.get("customer")).get("customer_code")
        reference = data.get("reference")
        amount = data.get("amount")
        if (
            authorization.get("channel") != "dedicated_nuban" or data.get("domain") != "test"
            or data.get("status") != "success" or data.get("currency") != "NGN"
            or not isinstance(reference, str) or not re.fullmatch(r"[A-Za-z0-9.=\-]{1,111}", reference)
            or type(amount) is not int or not 1 <= amount <= MAX_TARGET_KOBO
            or not isinstance(account, str) or not re.fullmatch(r"[0-9]{10}", account)
            or not isinstance(code, str) or not re.fullmatch(r"CUS_[A-Za-z0-9]{1,76}", code)
        ):
            raise ValueError("Invalid test dedicated-account deposit.")
        return cls(reference, amount, account, code)


def pay_cycle(data: dict) -> date:
    try:
        paid_at = datetime.fromisoformat(data["paid_at"])
        if paid_at.utcoffset() is None:
            raise ValueError
        return paid_at.astimezone(ZoneInfo("Africa/Lagos")).date().replace(day=1)
    except (KeyError, TypeError, ValueError, OverflowError):
        raise ProviderError("Paystack did not return a valid payment date.") from None


class Paystack:
    def __init__(self, client: httpx.Client, secret: str):
        self.client = client
        self.secret = secret

    def request(self, method, path, *, body=None, missing_ok=False):
        try:
            response = self.client.request(
                method, f"https://api.paystack.co{path}",
                headers={"Authorization": f"Bearer {self.secret}"},
                json=body,
            )
            if missing_ok and response.status_code == 404:
                return None
            response.raise_for_status()
            result = as_object(response.json())
        except (httpx.HTTPError, ValueError):
            raise ProviderError("Paystack could not complete the test request. Try again.") from None
        if result.get("status") is not True or not isinstance(result.get("data"), dict):
            raise ProviderError("Paystack returned an unexpected test response.")
        return result["data"]

    def provision(self, email: str, first_name: str, last_name: str, phone: str) -> dict:
        contact = {"first_name": first_name, "last_name": last_name, "phone": phone}
        customer = self.request("GET", f"/customer/{quote(email, safe='')}", missing_ok=True)
        existing = customer is not None
        if customer is None:
            customer = self.request("POST", "/customer", body={"email": email, **contact})
        code = customer.get("customer_code")
        if (
            customer.get("domain") != "test" or str(customer.get("email", "")).casefold() != email.casefold()
            or not isinstance(code, str) or not re.fullmatch(r"CUS_[A-Za-z0-9]{1,76}", code)
        ):
            raise ProviderError("Paystack did not confirm the test customer.")
        previous = as_object(customer.get("dedicated_account"))
        if type(previous.get("id")) is int and previous["id"] > 0:
            data = self.request("GET", f"/dedicated_account/{previous['id']}")
        else:
            if existing and any(not customer.get(field) for field in contact):
                self.request("PUT", f"/customer/{code}", body={field: customer.get(field) or value for field, value in contact.items()})
            data = self.request("POST", "/dedicated_account", body={"customer": code, "preferred_bank": "test-bank"})
        bank = as_object(data.get("bank"))
        account = data.get("account_number")
        if (
            data.get("active") is not True or data.get("assigned") is not True
            or data.get("currency") != "NGN" or bank.get("slug") != "test-bank"
            or as_object(data.get("customer")).get("customer_code") != code
            or not isinstance(account, str) or not re.fullmatch(r"[0-9]{10}", account)
            or type(data.get("id")) is not int or not 0 < data["id"] < 10**30
        ):
            raise ProviderError("Paystack did not confirm an assigned Nigerian test account.")
        return {
            "provider_id": str(data["id"]), "customer_code": code, "account_number": account,
            "bank_name": _required_text(bank.get("name"), 120),
            "account_name": _required_text(data.get("account_name"), 160),
        }

    def verify(self, reference: str) -> dict:
        return self.request("GET", f"/transaction/verify/{quote(reference, safe='')}")
