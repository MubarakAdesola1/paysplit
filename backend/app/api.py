from collections.abc import Iterator
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .ledger import wallet_balance_expression
from .auth import AuthenticatedUser, get_current_user
from .models import MAX_TARGET_KOBO, Profile, Wallet

router = APIRouter(prefix="/api/v1")
Category = Literal["Vacation", "Emergency", "Investment", "Savings", "Bills", "Personal"]
Color = Literal["Green", "Blue", "Orange", "Purple", "Black"]


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=45, pattern=r"^[^\p{Cc}]+$")]


class WalletCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Name
    category: Category
    target_kobo: Annotated[int, Field(strict=True, ge=1, le=MAX_TARGET_KOBO)] | None = None
    color: Color | None = None


class WalletRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    category: Category
    target_kobo: int | None
    balance_kobo: int
    currency: Literal["NGN"]
    color: Color | None
    created_at: datetime


class ProfileRead(BaseModel):
    id: UUID
    email: str | None
    created_at: datetime


def get_db(request: Request) -> Iterator[Session]:
    engine = request.app.state.engine
    if engine is None:
        raise HTTPException(status_code=503, detail="The database is not configured.")
    with Session(engine, expire_on_commit=False) as session:
        yield session


User = Annotated[AuthenticatedUser, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]


def ensure_profile(session: Session, user_id: UUID) -> None:
    session.execute(insert(Profile).values(id=user_id).on_conflict_do_nothing(index_elements=[Profile.id]))


@router.get("/me", response_model=ProfileRead)
def read_profile(user: User, session: Database) -> ProfileRead:
    ensure_profile(session, user.id)
    profile = session.get_one(Profile, user.id)
    session.commit()
    return ProfileRead(id=profile.id, email=user.email, created_at=profile.created_at)


@router.get("/wallets", response_model=list[WalletRead])
def list_wallets(user: User, session: Database) -> list[WalletRead]:
    query = (
        select(Wallet, wallet_balance_expression())
        .where(Wallet.owner_id == user.id)
        .order_by(Wallet.created_at.desc(), Wallet.id)
    )
    return [wallet_read(wallet, int(balance)) for wallet, balance in session.execute(query)]


def wallet_read(wallet: Wallet, balance: int) -> WalletRead:
    return WalletRead(
        id=wallet.id, name=wallet.name, category=wallet.category, target_kobo=wallet.target_kobo,
        balance_kobo=balance, currency=wallet.currency, color=wallet.color, created_at=wallet.created_at,
    )


@router.post("/wallets", response_model=WalletRead, status_code=status.HTTP_201_CREATED)
def create_wallet(payload: WalletCreate, user: User, session: Database) -> WalletRead:
    ensure_profile(session, user.id)
    wallet = Wallet(owner_id=user.id, **payload.model_dump())
    session.add(wallet)
    session.commit()
    session.refresh(wallet)
    return wallet_read(wallet, 0)
