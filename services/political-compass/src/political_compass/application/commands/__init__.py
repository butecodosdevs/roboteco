"""The write side. Each use case is a dataclass with its dependencies, so a test
calls it with a fake repository and no FastAPI in sight.

Commands never publish: they collect the events the aggregate emitted and hand them
to `repository.save`, which writes the state and the outbox rows in one transaction.
A dispatcher picks the rows up after commit. That ordering is the whole reason the
outbox exists.
"""

from __future__ import annotations

import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Final

from political_compass.application.ports import TestRepository
from political_compass.domain.events import DomainEvent, TestStarted
from political_compass.domain.test import CompassTest


def new_token() -> str:
    """32 bytes of urandom, URL-safe. The share link and the claim cookie use it."""
    return secrets.token_urlsafe(24)


async def _claimed(repository: TestRepository, edit_token: str, cookie: str) -> CompassTest:
    """Loads the aggregate and binds it to this browser.

    A token that does not exist is a `LookupError`; a token already claimed by
    another browser is the aggregate's `NotYourToken`. The HTTP layer turns the first
    into 404 and the second into 403.
    """
    test = await repository.by_edit_token(edit_token)
    if test is None:
        raise LookupError(edit_token)
    test.claim(cookie)
    return test


@dataclass(frozen=True, slots=True)
class AcceptNotice:
    """The consent. Nothing is stored before this call, and `consent_at` is not
    nullable, so a member who does not accept has no row at all.

    Idempotent: the second call for the same `edit_token` returns the existing test
    instead of starting over, but only to the browser that already owns it. A page
    refresh must not wipe a half-filled test, and the same refresh must not hand it
    to somebody else.
    """

    repository: TestRepository

    async def __call__(
        self,
        *,
        edit_token: str,
        guild_id: str,
        user_id: str,
        channel_id: str,
        cookie: str,
        now: datetime | None = None,
    ) -> CompassTest:
        moment = now or datetime.now(UTC)
        existing = await self.repository.by_edit_token(edit_token)
        if existing is not None:
            existing.claim(cookie, moment)
            return existing

        test = CompassTest.start(
            test_id=str(uuid.uuid4()),
            edit_token=edit_token,
            guild_id=guild_id,
            user_id=user_id,
            channel_id=channel_id,
            consent_at=moment,
            now=moment,
        )
        test.claim(cookie, moment)
        created = await self.repository.add(
            test,
            [
                TestStarted(
                    occurred_at=moment,
                    test_id=test.id,
                    guild_id=guild_id,
                    user_id=user_id,
                    consent_at=moment,
                )
            ],
        )
        if created:
            return test

        # A double click lost the race: the other request inserted the row first, so
        # this call reads it back and claims it like any other reopen.
        raced = await self.repository.by_edit_token(edit_token)
        if raced is None:
            raise LookupError(edit_token)
        raced.claim(cookie, moment)
        return raced


@dataclass(frozen=True, slots=True)
class AnswerStatement:
    repository: TestRepository

    async def __call__(
        self,
        *,
        edit_token: str,
        cookie: str,
        statement_id: int,
        answer: int,
        duration_ms: int,
    ) -> tuple[CompassTest, bool]:
        """Returns the aggregate and whether this answer finished the test."""
        test = await _claimed(self.repository, edit_token, cookie)
        events: list[DomainEvent] = [test.answer(statement_id, answer, duration_ms)]
        finished = test.finish()
        if finished is not None:
            events.append(finished)
        await self.repository.save(test, events)
        return test, finished is not None


@dataclass(frozen=True, slots=True)
class EnableSharing:
    repository: TestRepository

    async def __call__(self, *, edit_token: str, cookie: str) -> tuple[CompassTest, str]:
        test = await _claimed(self.repository, edit_token, cookie)
        # Reusing the existing token keeps a second press idempotent instead of
        # invalidating a link somebody already has open.
        share_token = test.share_token or new_token()
        event = test.enable_sharing(share_token)
        await self.repository.save(test, [] if event is None else [event])
        return test, share_token


@dataclass(frozen=True, slots=True)
class DisableSharing:
    repository: TestRepository

    async def __call__(self, *, edit_token: str, cookie: str) -> CompassTest:
        test = await _claimed(self.repository, edit_token, cookie)
        event = test.disable_sharing()
        await self.repository.save(test, [] if event is None else [event])
        return test


@dataclass(frozen=True, slots=True)
class DeleteTest:
    """What `/privacy delete` and `onGuildRemove` reach. Kills any share link by
    deleting the row."""

    repository: TestRepository

    async def __call__(self, *, guild_id: str | None, user_id: str | None) -> int:
        return await self.repository.delete(guild_id, user_id)


@dataclass(frozen=True, slots=True)
class ReclaimTest:
    """Unbinds the test from the browser that owns it, so the next Accept claims it
    again.

    The invite is deterministic and the cookie expires, so without this a member who
    clears cookies, switches device or waits 30 days is locked out of their own test
    for good. Only the bot calls this, from `/compasso-politico`, where Discord has
    already proved who is asking.
    """

    repository: TestRepository

    async def __call__(self, *, edit_token: str) -> bool:
        test = await self.repository.by_edit_token(edit_token)
        if test is None:
            return False
        test.release_claim()
        await self.repository.save(test, [])
        return True


__all__: Final = [
    "AcceptNotice",
    "AnswerStatement",
    "DeleteTest",
    "DisableSharing",
    "EnableSharing",
    "ReclaimTest",
    "new_token",
]
