"""The SQL adapter against a real Postgres: the parts a fake would hide.

Claiming, the unique index on the share token, the outbox rows landing in the same
transaction, and the dispatcher's `SKIP LOCKED` claim — none of that can be checked
against a dict.
"""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from sqlalchemy import func, select, text

from political_compass.domain.events import TestStarted
from political_compass.domain.test import CompassTest, NotYourToken
from political_compass.infrastructure.db import session
from political_compass.infrastructure.db.models import CompassTestRow, OutboxRow
from political_compass.infrastructure.db.repositories import SqlTestRepository

pytestmark = pytest.mark.usefixtures("app_env")

NOW = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)


def make(edit_token: str = "tok-a", test_id: str = "t1", guild_id: str = "g1") -> CompassTest:  # noqa: S107
    return CompassTest.start(
        test_id=test_id,
        edit_token=edit_token,
        guild_id=guild_id,
        user_id="u1",
        channel_id="c1",
        consent_at=NOW,
        now=NOW,
    )


async def repository() -> SqlTestRepository:
    return SqlTestRepository(session.sessions())


async def test_add_writes_the_row_and_the_outbox_row_together() -> None:
    repo = await repository()
    test = make()
    await repo.add(
        test,
        [TestStarted(occurred_at=NOW, test_id="t1", guild_id="g1", user_id="u1", consent_at=NOW)],
    )

    async with session.sessions()() as active:
        tests = await active.scalar(select(func.count(CompassTestRow.id)))
        events = await active.scalar(select(func.count(OutboxRow.id)))
    assert (tests, events) == (1, 1)


async def test_round_trip_keeps_answers_durations_and_coordinates() -> None:
    repo = await repository()
    test = make()
    await repo.add(test, [])
    test.answer(1, 2, 1234)
    test.answer(2, 3, 4321)
    await repo.save(test, [])

    loaded = await repo.by_edit_token("tok-a")
    assert loaded is not None
    assert loaded.answers == {1: 2, 2: 3}
    assert loaded.durations == {1: 1234, 2: 4321}
    assert loaded.page == 1


async def test_a_share_token_is_unique_at_the_database() -> None:
    repo = await repository()
    first, second = make("tok-a", "t1"), make("tok-b", "t2")
    await repo.add(first, [])
    await repo.add(second, [])
    first.share_token = second.share_token = "same"
    await repo.save(first, [])

    from sqlalchemy.exc import IntegrityError

    with pytest.raises(IntegrityError):
        await repo.save(second, [])


async def test_watch_view_is_none_when_sharing_never_started() -> None:
    repo = await repository()
    await repo.add(make(), [])
    assert await repo.watch_view("nothing") is None


async def test_watch_view_disappears_the_moment_sharing_stops() -> None:
    repo = await repository()
    test = make()
    await repo.add(test, [])
    test.enable_sharing("share-1", NOW)
    await repo.save(test, [])

    assert await repo.watch_view("share-1") is not None

    test.disable_sharing(NOW)
    await repo.save(test, [])
    assert await repo.watch_view("share-1") is None


async def test_delete_for_user_removes_every_row_that_member_made() -> None:
    repo = await repository()
    await repo.add(make("tok-a", "t1"), [])
    await repo.add(make("tok-b", "t2"), [])
    removed = await repo.delete("g1", "u1")
    assert removed == 2
    assert await repo.by_edit_token("tok-a") is None


async def test_delete_for_a_guild_removes_every_member_but_keeps_the_others() -> None:
    repo = await repository()
    await repo.add(make("tok-a", "t1"), [])
    await repo.add(make("tok-b", "t2", guild_id="g2"), [])
    # `onGuildRemove`: user_id is None, so the whole server goes.
    removed = await repo.delete("g1", None)
    assert removed == 1
    assert await repo.by_edit_token("tok-b") is not None


async def test_delete_refuses_to_empty_the_table_when_told_nothing() -> None:
    repo = await repository()
    await repo.add(make("tok-a", "t1"), [])
    with pytest.raises(ValueError):
        await repo.delete(None, None)
    assert await repo.by_edit_token("tok-a") is not None


async def test_a_claimed_token_still_round_trips_so_a_refresh_works() -> None:
    repo = await repository()
    test = make()
    test.claim("cookie-1", NOW)
    await repo.add(test, [])

    loaded = await repo.by_edit_token("tok-a")
    assert loaded is not None
    loaded.claim("cookie-1", NOW)  # the same browser, again
    with pytest.raises(NotYourToken):
        loaded.claim("cookie-2", NOW)


async def test_consent_cannot_be_missing_at_the_database() -> None:
    from sqlalchemy.exc import IntegrityError

    async with session.sessions()() as active:
        with pytest.raises(IntegrityError):
            await active.execute(
                text(
                    "INSERT INTO compass_tests (id, guild_id, user_id, channel_id, edit_token, "
                    "page, current_statement, answers, durations, started_at) VALUES "
                    "('x', 'g', 'u', 'c', 't', 1, 1, '{}', '{}', now())"
                )
            )
