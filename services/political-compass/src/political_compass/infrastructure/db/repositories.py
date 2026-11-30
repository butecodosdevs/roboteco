"""The repository: aggregate in, rows out, and back.

`save()` writes the current state and appends one outbox row per event inside the
same transaction. A crash between the two is impossible, so the outbox is a real
outbox and not a hopeful `await post()` after commit.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from political_compass.application.queries import watch_view_of
from political_compass.domain.events import DomainEvent
from political_compass.domain.test import CompassTest

from .models import CompassTestRow, OutboxRow


def _int_keys(raw: dict[str, Any] | None) -> dict[int, int]:
    return {int(key): int(value) for key, value in (raw or {}).items()}


class SqlTestRepository:
    """Implements `application.ports.TestRepository` and `WatchView`."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def add(self, test: CompassTest, events: Sequence[DomainEvent] = ()) -> bool:
        """`False` when the row already exists, which is how a concurrent Accept
        learns it lost the race instead of raising on the unique index."""
        async with self._sessions() as session, session.begin():
            inserted = (
                await session.execute(
                    insert(CompassTestRow)
                    .values(_values_of(test))
                    .on_conflict_do_nothing(index_elements=[CompassTestRow.edit_token])
                    .returning(CompassTestRow.id)
                )
            ).scalar_one_or_none()
            if inserted is None:
                return False
            _outbox(session, events)
            return True

    async def by_edit_token(self, edit_token: str) -> CompassTest | None:
        async with self._sessions() as session:
            row = await session.scalar(
                select(CompassTestRow).where(CompassTestRow.edit_token == edit_token)
            )
        return None if row is None else _test_of(row)

    async def save(self, test: CompassTest, events: Sequence[DomainEvent] = ()) -> None:
        async with self._sessions() as session, session.begin():
            row = await session.get(CompassTestRow, test.id, with_for_update=True)
            if row is None:
                session.add(_row_of(test))
            else:
                _apply(row, test)
            _outbox(session, events)

    async def delete(self, guild_id: str | None, user_id: str | None) -> int:
        """`user_id=None` is `onGuildRemove`: every member's rows in that server.
        `guild_id=None` is `/privacy delete` without a server in mind: all of them."""
        if guild_id is None and user_id is None:
            raise ValueError("refusing to delete every row: give a guild or a user")
        async with self._sessions() as session, session.begin():
            conditions = []
            if user_id is not None:
                conditions.append(CompassTestRow.user_id == user_id)
            if guild_id is not None:
                conditions.append(CompassTestRow.guild_id == guild_id)
            result = await session.execute(delete(CompassTestRow).where(*conditions))
        return int(result.rowcount or 0)  # type: ignore[attr-defined]

    # ---- WatchView ----------------------------------------------------------

    async def watch_view(self, share_token: str) -> dict[str, object] | None:
        """One row, one SELECT. Turning sharing off nulls the token, so a link that
        was revoked is a 404 rather than a stale view."""
        async with self._sessions() as session:
            row = await session.scalar(
                select(CompassTestRow).where(CompassTestRow.share_token == share_token)
            )
        return None if row is None else watch_view_of(_test_of(row))


def _outbox(session: AsyncSession, events: Sequence[DomainEvent]) -> None:
    for event in events:
        session.add(OutboxRow(event=event.name, payload=event.payload()))


def _values_of(test: CompassTest) -> dict[str, Any]:
    return {
        "id": test.id,
        "guild_id": test.guild_id,
        "user_id": test.user_id,
        "channel_id": test.channel_id,
        "edit_token": test.edit_token,
        "share_token": test.share_token,
        "page": test.page,
        "current_statement": test.current_statement,
        "answers": {str(k): v for k, v in test.answers.items()},
        "durations": {str(k): v for k, v in test.durations.items()},
        "economic": test.economic,
        "social": test.social,
        "consent_at": test.consent_at,
        "started_at": test.started_at,
        "finished_at": test.finished_at,
        "claimed_at": test.claimed_at,
        "claim_cookie": test.claim_cookie,
    }


def _row_of(test: CompassTest) -> CompassTestRow:
    return CompassTestRow(**_values_of(test))


def _apply(row: CompassTestRow, test: CompassTest) -> None:
    row.share_token = test.share_token
    row.page = test.page
    row.current_statement = test.current_statement
    row.answers = {str(k): v for k, v in test.answers.items()}
    row.durations = {str(k): v for k, v in test.durations.items()}
    row.economic = test.economic
    row.social = test.social
    row.finished_at = test.finished_at
    row.claimed_at = test.claimed_at
    row.claim_cookie = test.claim_cookie


def _test_of(row: CompassTestRow) -> CompassTest:
    return CompassTest(
        id=row.id,
        guild_id=row.guild_id,
        user_id=row.user_id,
        channel_id=row.channel_id,
        edit_token=row.edit_token,
        consent_at=row.consent_at,
        started_at=row.started_at,
        page=row.page,
        current_statement=row.current_statement,
        answers=_int_keys(row.answers),
        durations=_int_keys(row.durations),
        economic=row.economic,
        social=row.social,
        finished_at=row.finished_at,
        share_token=row.share_token,
        claimed_at=row.claimed_at,
        claim_cookie=row.claim_cookie,
    )
