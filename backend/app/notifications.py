import asyncio
import logging
import smtplib
import ssl
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import format_datetime
from uuid import UUID, uuid4

from sqlalchemy import or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .auth import AuthenticatedUser
from .config import Settings
from .models import Notification, Profile

logger = logging.getLogger("uvicorn.error.paysplit.notifications")


def remember_notification_email(session: Session, user: AuthenticatedUser) -> None:
    email = user.email if user.email_confirmed and user.email and len(user.email) <= 254 else None
    session.execute(update(Profile).where(
        Profile.id == user.id, Profile.notification_email.is_distinct_from(email),
    ).values(notification_email=email))


def record_notification(session: Session, owner: UUID, kind: str, source: UUID, title: str, message: str) -> None:
    session.execute(insert(Notification).values(
        id=uuid4(), owner_id=owner, kind=kind, source_id=source, title=title, message=message,
    ).on_conflict_do_nothing(constraint="notification_event_key"))


def send_email(settings: Settings, notice: Notification, recipient: str) -> None:
    message = EmailMessage()
    message["From"] = settings.smtp_from_email
    message["To"] = recipient
    message["Subject"] = f"PaySplit: {notice.title}"
    message["Date"] = format_datetime(datetime.now(timezone.utc))
    message["Message-ID"] = f"<{notice.id}@notifications.paysplit>"
    message.set_content(notice.message)
    context = ssl.create_default_context()
    if settings.smtp_security == "ssl":
        smtp = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=8, context=context)
    else:
        smtp = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=8)
    try:
        if settings.smtp_security == "starttls":
            smtp.starttls(context=context)
        if settings.smtp_username:
            smtp.login(settings.smtp_username, settings.smtp_password.get_secret_value())
        smtp.send_message(message)
    finally:
        smtp.close()


def deliver_notifications(engine, settings: Settings, *, limit: int = 10) -> None:
    if not settings.smtp_enabled:
        return
    for _ in range(limit):
        now = datetime.now(timezone.utc)
        with Session(engine) as session:
            row = session.execute(select(Notification, Profile.notification_email).join(
                Profile, Profile.id == Notification.owner_id,
            ).where(
                Notification.email_sent_at.is_(None), Profile.notification_email.is_not(None),
                or_(Notification.email_retry_at.is_(None), Notification.email_retry_at <= now),
            ).order_by(Notification.created_at, Notification.id).limit(1).with_for_update(
                of=Notification, skip_locked=True,
            )).first()
            if row is None:
                return
            notice, recipient = row
            try:
                send_email(settings, notice, recipient)
            except (OSError, smtplib.SMTPException, ValueError) as exc:
                notice.email_retry_at = now + timedelta(minutes=5)
                logger.warning("Notification SMTP delivery failed (%s)", type(exc).__name__)
            else:
                notice.email_sent_at = datetime.now(timezone.utc)
                notice.email_retry_at = None
            session.commit()


async def notification_worker(engine, settings: Settings, stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            await asyncio.to_thread(deliver_notifications, engine, settings)
        except SQLAlchemyError:
            logger.warning("Notification email queue is unavailable")
        try:
            await asyncio.wait_for(stop.wait(), timeout=15)
        except TimeoutError:
            pass
