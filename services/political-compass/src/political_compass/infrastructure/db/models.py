"""SQLAlchemy models and the outbox table.

The service owns its own schema and its own migration line: Alembic here, drizzle
in the Node bot. The two never share a migration history, and the only thing they
share is the Postgres instance.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    DateTime,
    Float,
    Index,
    Integer,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class CompassTestRow(Base):
    __tablename__ = "compass_tests"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    guild_id: Mapped[str] = mapped_column(String(32), index=True)
    user_id: Mapped[str] = mapped_column(String(32), index=True)
    channel_id: Mapped[str] = mapped_column(String(32))
    # The invite is signed, so it is longer than a bare token: `Text` here, with the
    # unique index doing the work a length constraint would.
    edit_token: Mapped[str] = mapped_column(Text, unique=True, index=True)
    share_token: Mapped[str | None] = mapped_column(String(64), unique=True, index=True)
    page: Mapped[int] = mapped_column(Integer, default=1)
    current_statement: Mapped[int] = mapped_column(Integer, default=1)
    answers: Mapped[dict[str, int]] = mapped_column(JSONB, default=dict)
    durations: Mapped[dict[str, int]] = mapped_column(JSONB, default=dict)
    economic: Mapped[float | None] = mapped_column(Float)
    social: Mapped[float | None] = mapped_column(Float)
    # Not nullable on purpose: a row without consent must not exist, and the
    # aggregate's constructor enforces the same rule one layer up.
    consent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    claim_cookie: Mapped[str | None] = mapped_column(String(64))


class OutboxRow(Base):
    """One row per event, written in the same transaction as the state change.

    Dispatched after commit, so a crash between the write and the webhook leaves a
    row to retry rather than a message nobody knows was lost.
    """

    __tablename__ = "compass_outbox"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    event: Mapped[str] = mapped_column(String(64), index=True)
    payload: Mapped[dict[str, object]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(Text)

    # The dispatcher's query is exactly this predicate; a partial index keeps it
    # from scanning a table that grows by 62 rows per test.
    __table_args__ = (
        Index("ix_compass_outbox_pending", "id", postgresql_where=text("delivered_at IS NULL")),
    )
