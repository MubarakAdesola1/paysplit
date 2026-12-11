import hashlib
import hmac
import json
import logging
from datetime import UTC, datetime, timedelta
from secrets import token_hex
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from .api import Database, User, ensure_profile
from .notifications import remember_notification_email
from .hepaid import HePaid
from .ledger import ExecutionError, record_confirmed_salary
from .models import Profile
from .paystack import Deposit, Paystack, ProviderError, as_object, pay_cycle
from .provider_models import HePaidSalaryAccount, IdentityAttempt, SalaryAccount

router = APIRouter(prefix="/api/v1", tags=["provider sandbox"])
ATTEMPT_DURATION = timedelta(hours=24)
logger = logging.getLogger("uvicorn.error.paysplit.dojah")


def lock_profile(session, owner_id) -> Profile:
    return session.scalars(select(Profile).where(Profile.id == owner_id).with_for_update()).one()


def current_attempt(session, owner_id):
    return session.scalar(select(IdentityAttempt).where(IdentityAttempt.owner_id == owner_id)
                          .order_by(IdentityAttempt.created_at.desc(), IdentityAttempt.reference.desc()).limit(1))


def identity_status(profile, attempt) -> dict:
    status = attempt.status if attempt else "not_started"
    if status == "pending" and attempt.created_at < datetime.now(UTC) - ATTEMPT_DURATION:
        status = "expired"
    return {"status": status, "financially_eligible": bool(profile and profile.financially_eligible)}


@router.get("/identity-verification")
def get_identity_verification(user: User, session: Database):
    remember_notification_email(session, user)
    session.commit()
    return identity_status(session.get(Profile, user.id), current_attempt(session, user.id))


@router.post("/identity-verification/attempts")
def start_identity_verification(request: Request, user: User, session: Database):
    settings = request.app.state.settings
    required = {
        "DOJAH_SANDBOX_APP_ID": settings.dojah_sandbox_app_id,
        "DOJAH_SANDBOX_PUBLIC_KEY": settings.dojah_sandbox_public_key,
        "DOJAH_SANDBOX_WIDGET_ID": settings.dojah_sandbox_widget_id,
        "DOJAH_WEBHOOK_SECRET": settings.dojah_webhook_secret,
    }
    missing = [name for name, value in required.items() if not value]
    if missing:
        raise HTTPException(503, "Dojah sandbox verification is not configured. Set " + ", ".join(missing) + ".")
    ensure_profile(session, user.id)
    remember_notification_email(session, user)
    profile = lock_profile(session, user.id)
    if profile.financially_eligible:
        raise HTTPException(409, "This profile is already eligible.")

    attempt = current_attempt(session, user.id)
    if identity_status(profile, attempt)["status"] != "pending" or attempt.widget_id != settings.dojah_sandbox_widget_id:
        attempt = IdentityAttempt(reference=token_hex(16), owner_id=user.id,
                                  widget_id=settings.dojah_sandbox_widget_id, status="pending")
        session.add(attempt)
    session.commit()
    return {"reference_id": attempt.reference, "widget_id": attempt.widget_id,
            "app_id": settings.dojah_sandbox_app_id, "public_key": settings.dojah_sandbox_public_key}


async def signed_event(request: Request, header: str, secret, algorithm) -> dict:
    if not secret:
        raise HTTPException(503, "This provider webhook is not configured.")
    supplied = request.headers.get(header, "")
    if len(supplied) != algorithm().digest_size * 2 or not supplied.isascii():
        raise HTTPException(401, "Invalid provider signature.")
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 1024 * 1024:
            raise HTTPException(413, "Provider event is too large.")
        raw.extend(chunk)
    expected = hmac.new(secret.get_secret_value().encode(), raw, algorithm).hexdigest()
    if not hmac.compare_digest(expected, supplied):
        raise HTTPException(401, "Invalid provider signature.")
    try:
        parsed = json.loads(raw)
    except (ValueError, RecursionError):
        raise HTTPException(400, "Invalid provider event.") from None
    if not isinstance(parsed, dict):
        raise HTTPException(400, "Invalid provider event.")
    return parsed


async def dojah_event(request: Request) -> dict:
    try:
        return await signed_event(request, "x-dojah-signature", request.app.state.settings.dojah_webhook_secret, hashlib.sha256)
    except HTTPException as exc:
        logger.warning("Dojah webhook refused: HTTP %d", exc.status_code)
        raise


def ignored_dojah_event(reason: str) -> dict[str, str]:
    logger.info("Dojah webhook ignored: %s", reason)
    return {"status": "ignored"}


@router.post("/webhooks/dojah")
def process_identity_verification(
    event: Annotated[dict, Depends(dojah_event)], request: Request, session: Database,
):
    reference = event.get("reference_id")
    if not isinstance(reference, str) or len(reference) != 32:
        return ignored_dojah_event("missing or invalid attempt reference")
    attempt = session.get(IdentityAttempt, reference)
    if attempt is None:
        return ignored_dojah_event("attempt reference not found")
    if event.get("widget_id") != attempt.widget_id or attempt.widget_id != request.app.state.settings.dojah_sandbox_widget_id:
        return ignored_dojah_event("widget does not match")
    profile = lock_profile(session, attempt.owner_id)
    session.refresh(attempt)
    now = datetime.now(UTC)
    latest = current_attempt(session, attempt.owner_id)
    if attempt.status != "pending" or latest is not attempt or attempt.created_at < now - ATTEMPT_DURATION:
        return ignored_dojah_event("attempt already processed, superseded, or expired")
    result = event.get("verification_status")
    if result not in ("Completed", "Failed", "Abandoned"):
        return ignored_dojah_event("no recognized terminal result")

    steps = as_object(event.get("data"))
    country = as_object(steps.get("countries"))
    government = as_object(steps.get("government_data"))
    id_type = event.get("id_type")
    country_passed = country.get("status") is True and as_object(country.get("data")).get("country") == "Nigeria"
    identity_passed = (
        id_type in ("BVN", "NIN") and government.get("status") is True
        and bool(as_object(as_object(government.get("data")).get(id_type.lower())))
    )
    liveness_passed = as_object(steps.get("selfie")).get("status") is True
    approved = result == "Completed" and event.get("status") is True and country_passed and identity_passed and liveness_passed
    attempt.status = "verified" if approved else "rejected"
    if approved:
        profile.financially_eligible = True
    session.commit()
    logger.info(
        "Dojah webhook saved: status=%s nigeria=%s identity=%s liveness=%s",
        attempt.status, country_passed, identity_passed, liveness_passed,
    )
    return {"status": "received"}


AccountName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60, pattern=r"^[^\p{Cc}]+$")]


class ProvisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    first_name: AccountName
    last_name: AccountName
    phone: Annotated[str, StringConstraints(pattern=r"^\+234[0-9]{10}$")]


def salary_account_status(profile, account, *, provider="paystack") -> dict:
    status = ("ready" if account else "not_started") if provider == "hepaid" else (
        account.status if account else "not_started"
    )
    return {
        "status": status,
        "provider": provider,
        "financially_eligible": bool(profile and profile.financially_eligible),
        "environment": "test",
        "account": {
            "bank_name": account.bank_name, "account_name": account.account_name,
            "account_number": account.account_number, "currency": "NGN",
        } if status == "ready" else None,
    }


@router.get("/salary-account")
def read_salary_account(request: Request, user: User, session: Database):
    provider = request.app.state.settings.salary_payment_provider
    model = HePaidSalaryAccount if provider == "hepaid" else SalaryAccount
    return salary_account_status(session.get(Profile, user.id), session.get(model, user.id), provider=provider)


def paystack_client(request: Request) -> Paystack:
    secret = request.app.state.settings.paystack_test_secret_key
    if not secret:
        raise HTTPException(503, "Paystack test account access is not configured.")
    return Paystack(request.app.state.provider_client, secret.get_secret_value())


@router.post("/salary-account")
def provision_salary_account(payload: ProvisionRequest, request: Request, user: User, session: Database):
    profile = session.scalar(select(Profile).where(Profile.id == user.id).with_for_update())
    if not profile or not profile.financially_eligible:
        raise HTTPException(403, "Complete identity and liveness verification to set up a salary account.")
    remember_notification_email(session, user)
    settings = request.app.state.settings
    if settings.salary_payment_provider == "hepaid":
        existing = session.get(HePaidSalaryAccount, user.id)
        if existing is not None:
            session.commit()
            return salary_account_status(profile, existing, provider="hepaid")
        if not user.email or not user.email_confirmed:
            raise HTTPException(403, "Confirm your Supabase email before setting up a salary account.")
        if not settings.hepaid_secret_key or not settings.hepaid_sandbox_bvn:
            raise HTTPException(503, "HePaid sandbox account provisioning is not configured.")
        try:
            details = HePaid(request.app.state.provider_client, settings).provision(
                owner=user.id, email=user.email, name=f"{payload.first_name} {payload.last_name}",
                bvn=settings.hepaid_sandbox_bvn.get_secret_value(),
            )
            saved = HePaidSalaryAccount(owner_id=user.id, **details)
            session.add(saved)
            session.commit()
        except ProviderError as exc:
            raise HTTPException(502, str(exc)) from None
        except IntegrityError:
            session.rollback()
            raise HTTPException(409, "This HePaid test account is already assigned.") from None
        return salary_account_status(profile, saved, provider="hepaid")
    account = session.get(SalaryAccount, user.id)
    if account and account.status == "ready":
        session.commit()
        return salary_account_status(profile, account)
    if not user.email or not user.email_confirmed:
        raise HTTPException(403, "Confirm your Supabase email before setting up a salary account.")
    provider = paystack_client(request)
    try:
        details = provider.provision(user.email, payload.first_name, payload.last_name, payload.phone)
        if account is None:
            account = SalaryAccount(owner_id=user.id, status="ready", **details)
            session.add(account)
        else:
            for field, value in details.items():
                setattr(account, field, value)
            account.status = "ready"
        session.commit()
    except ProviderError as exc:
        if account is None:
            session.add(SalaryAccount(owner_id=user.id, status="failed"))
        session.commit()
        raise HTTPException(502, str(exc)) from None
    except IntegrityError:
        session.rollback()
        raise HTTPException(409, "This Paystack test account is already assigned.") from None
    return salary_account_status(profile, account)


async def paystack_event(request: Request) -> dict:
    return await signed_event(request, "x-paystack-signature",
                              request.app.state.settings.paystack_test_secret_key, hashlib.sha512)


@router.post("/webhooks/paystack")
def process_salary_deposit(event: Annotated[dict, Depends(paystack_event)], request: Request, session: Database):
    data = as_object(event.get("data"))
    if event.get("event") != "charge.success" or as_object(data.get("authorization")).get("channel") != "dedicated_nuban":
        return {"status": "ignored"}
    try:
        deposit = Deposit.from_payload(data)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    try:
        verified = paystack_client(request).verify(deposit.reference)
        confirmed = Deposit.from_payload(verified)
        cycle = pay_cycle(verified)
    except ProviderError as exc:
        raise HTTPException(503, str(exc)) from None
    except ValueError:
        raise HTTPException(422, "Paystack did not verify a successful test salary deposit.") from None
    if confirmed != deposit:
        raise HTTPException(422, "Paystack verification did not match the deposit event.")
    account = session.scalar(select(SalaryAccount).where(
        SalaryAccount.status == "ready", SalaryAccount.account_number == confirmed.account_number,
        SalaryAccount.customer_code == confirmed.customer_code,
    ))
    if account is None:
        raise HTTPException(422, "This deposit does not match a PaySplit test salary account.")
    try:
        credit, run, _ = record_confirmed_salary(
            session, account.owner_id, f"paystack:{confirmed.reference}", cycle, confirmed.amount,
        )
        session.commit()
    except ExecutionError as exc:
        raise HTTPException(exc.status, str(exc)) from None
    return {"status": "recorded", "credit_id": credit.id, "run_id": run.id if run else None}
