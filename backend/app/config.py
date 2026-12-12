import json
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import AnyHttpUrl, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict
from sqlalchemy.engine import make_url

LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[1] / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    app_env: Literal["development", "production"] = "development"
    demo_mode: bool = False
    salary_simulation_enabled: bool = False
    database_url: SecretStr | None = None
    demo_database_url: SecretStr | None = None
    frontend_origins: Annotated[list[str], NoDecode] = ["http://localhost:5173"]
    supabase_url: AnyHttpUrl | None = None
    supabase_publishable_key: SecretStr | None = None
    admin_user_ids: Annotated[frozenset[UUID], NoDecode] = frozenset()
    dojah_sandbox_app_id: str | None = None
    dojah_sandbox_public_key: str | None = None
    dojah_sandbox_widget_id: str | None = None
    dojah_webhook_secret: SecretStr | None = None
    paystack_test_secret_key: SecretStr | None = None
    salary_payment_provider: Literal["paystack", "hepaid"] = "paystack"
    hepaid_secret_key: SecretStr | None = None
    hepaid_webhook_secret: SecretStr | None = None
    hepaid_sandbox_bvn: SecretStr | None = None
    hepaid_recipient_encryption_key: SecretStr | None = None
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_security: Literal["starttls", "ssl", "plain"] = "starttls"
    smtp_username: str = ""
    smtp_password: SecretStr | None = None
    smtp_from_email: str = ""

    @property
    def smtp_enabled(self) -> bool:
        password = self.smtp_password.get_secret_value() if self.smtp_password else ""
        return bool(self.smtp_host and self.smtp_from_email and bool(self.smtp_username) == bool(password))

    @property
    def active_database_url(self) -> SecretStr | None:
        return self.demo_database_url if self.demo_mode else self.database_url

    @field_validator("admin_user_ids", mode="before")
    @classmethod
    def parse_admin_user_ids(cls, value):
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @field_validator("hepaid_secret_key")
    @classmethod
    def validate_hepaid_test_key(cls, value: SecretStr | None) -> SecretStr | None:
        if value and not value.get_secret_value().startswith("hp_test_sk_"):
            raise ValueError("HEPAID_SECRET_KEY must be a HePaid test secret key")
        return value

    @field_validator("hepaid_sandbox_bvn")
    @classmethod
    def validate_hepaid_fixture_identity(cls, value: SecretStr | None) -> SecretStr | None:
        if value and value.get_secret_value() != "22222222222":
            raise ValueError("HEPAID_SANDBOX_BVN must be the documented synthetic HePaid sample")
        return value

    @field_validator("dojah_sandbox_app_id", "dojah_sandbox_public_key", "dojah_sandbox_widget_id", "dojah_webhook_secret", mode="before")
    @classmethod
    def normalize_dojah_setting(cls, value):
        return (value.strip() or None) if isinstance(value, str) else value

    @field_validator("paystack_test_secret_key")
    @classmethod
    def validate_paystack_test_key(cls, value: SecretStr | None) -> SecretStr | None:
        if value and not value.get_secret_value().startswith("sk_test_"):
            raise ValueError("PAYSTACK_TEST_SECRET_KEY must be a Paystack test secret key")
        return value

    @model_validator(mode="after")
    def validate_demo_mode(self):
        if not self.demo_mode:
            return self
        if self.app_env != "development":
            raise ValueError("DEMO_MODE may only be enabled with APP_ENV=development")
        if not self.demo_database_url:
            raise ValueError("DEMO_MODE requires a dedicated loopback DEMO_DATABASE_URL")
        demo = make_url(self.demo_database_url.get_secret_value())
        if demo.host not in LOOPBACK_HOSTS or not demo.database or demo.query.keys() & {"host", "hostaddr", "port", "dbname", "service"}:
            raise ValueError("DEMO_DATABASE_URL must name a local PostgreSQL database without connection-routing overrides")
        if self.database_url:
            normal = make_url(self.database_url.get_secret_value())
            if normal.host in LOOPBACK_HOSTS and (normal.port or 5432, normal.database) == (demo.port or 5432, demo.database):
                raise ValueError("DEMO_DATABASE_URL must be separate from DATABASE_URL")
        return self

    @field_validator("database_url", "demo_database_url", mode="before")
    @classmethod
    def validate_database_url(cls, value, info) -> SecretStr | None:
        if value is None or (info.field_name == "demo_database_url" and isinstance(value, str) and not value.strip()):
            return None
        raw = value.get_secret_value() if isinstance(value, SecretStr) else value
        url = make_url(raw.replace("postgres://", "postgresql://", 1) if raw.startswith("postgres://") else raw)
        if url.drivername not in {"postgresql", "postgresql+psycopg"}:
            raise ValueError("Database URLs must use PostgreSQL with psycopg")
        return SecretStr(url.set(drivername="postgresql+psycopg").render_as_string(hide_password=False))

    @field_validator("frontend_origins", mode="before")
    @classmethod
    def validate_origins(cls, values: str | list[str]) -> list[str]:
        if isinstance(values, str):
            raw = values.strip()
            values = json.loads(raw) if raw.startswith("[") else raw.split(",") if raw else []
        if not isinstance(values, list) or any(not isinstance(value, str) for value in values):
            raise ValueError("FRONTEND_ORIGINS must contain exact HTTP or HTTPS origins")
        origins = []
        for value in values:
            origin = urlsplit(value.strip())
            if (
                origin.scheme not in {"http", "https"}
                or not origin.hostname
                or origin.username is not None
                or origin.path not in {"", "/"}
                or origin.query
                or origin.fragment
                or "*" in value
            ):
                raise ValueError("FRONTEND_ORIGINS must contain exact HTTP or HTTPS origins")
            origins.append(f"{origin.scheme}://{origin.netloc}")
        return origins

    @field_validator("supabase_url")
    @classmethod
    def validate_supabase_url(cls, value: AnyHttpUrl | None) -> AnyHttpUrl | None:
        if value is not None and (
            value.path not in {None, "", "/"} or value.query or value.fragment or value.username
        ):
            raise ValueError("SUPABASE_URL must be the Supabase project root URL")
        return value
