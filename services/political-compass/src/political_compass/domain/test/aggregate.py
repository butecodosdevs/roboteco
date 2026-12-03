"""The aggregate.

`CompassTest` is the consistency boundary. The two invariants live here, not in a
route handler:

* answers are accepted only while `finished_at is None`;
* one statement has at most one answer.

`consent_at` is part of the constructor, so a test without consent cannot be
built — which is the same rule the database enforces with `NOT NULL`.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Final

from ..events import (
    SharingDisabled,
    SharingEnabled,
    StatementAnswered,
    TestFinished,
    TestStarted,
)
from ..scoring import ANSWERS, score
from ..statements import STATEMENTS, page_of

#: How long one statement may take before the duration is clamped. A browser tab
#: left open overnight must not skew the per-statement metrics.
MAX_DURATION_MS: Final[int] = 60 * 60 * 1000


class TestFinishedError(Exception):
    """Raised when an answer arrives after the last page was saved."""


class NotYourToken(Exception):
    """Raised when a token is not the one bound to this test."""


@dataclass(slots=True)
class CompassTest:
    id: str
    guild_id: str
    user_id: str
    channel_id: str
    edit_token: str
    consent_at: datetime
    started_at: datetime
    page: int = 1
    current_statement: int = 1
    answers: dict[int, int] = field(default_factory=dict)
    durations: dict[int, int] = field(default_factory=dict)
    economic: float | None = None
    social: float | None = None
    finished_at: datetime | None = None
    share_token: str | None = None
    claimed_at: datetime | None = None
    claim_cookie: str | None = None

    # ---- construction -------------------------------------------------------

    @classmethod
    def start(
        cls,
        *,
        test_id: str,
        edit_token: str,
        guild_id: str,
        user_id: str,
        channel_id: str,
        consent_at: datetime,
        now: datetime | None = None,
    ) -> CompassTest:
        moment = now or datetime.now(UTC)
        return cls(
            id=test_id,
            guild_id=guild_id,
            user_id=user_id,
            channel_id=channel_id,
            edit_token=edit_token,
            consent_at=consent_at,
            started_at=moment,
        )

    # ---- invariants ---------------------------------------------------------

    def claim(self, cookie: str, now: datetime | None = None) -> None:
        """Binds the link to the first browser. A different cookie is refused."""
        if self.claimed_at is None:
            self.claimed_at = now or datetime.now(UTC)
            self.claim_cookie = cookie
            return
        if self.claim_cookie != cookie:
            raise NotYourToken(self.id)

    def answer(self, statement_id: int, value: int, duration_ms: int) -> StatementAnswered:
        if self.finished_at is not None:
            raise TestFinishedError(self.id)
        if value not in ANSWERS:
            raise ValueError(f"answer {value} is not one of {ANSWERS}")

        # One answer per statement: re-answering replaces, so a member who goes
        # back a page does not inflate the score or the timings.
        self.answers[statement_id] = value
        self.durations[statement_id] = max(0, min(duration_ms, MAX_DURATION_MS))
        self.page = page_of(statement_id)
        self.current_statement = statement_id

        return StatementAnswered(
            occurred_at=datetime.now(UTC),
            test_id=self.id,
            statement_id=statement_id,
            answer=value,
            duration_ms=self.durations[statement_id],
        )

    def finish(self, now: datetime | None = None) -> TestFinished | None:
        """Computes and freezes the coordinates once every page is answered."""
        if self.finished_at is not None:
            return None
        if len(self.answers) < len(STATEMENTS):
            return None

        totals = score(self.answers)
        self.economic = totals["x"]
        self.social = totals["y"]
        self.finished_at = now or datetime.now(UTC)
        return TestFinished(
            occurred_at=self.finished_at,
            test_id=self.id,
            economic=self.economic,
            social=self.social,
        )

    # ---- sharing ------------------------------------------------------------

    def enable_sharing(
        self, share_token: str, now: datetime | None = None
    ) -> SharingEnabled | None:
        """Starting twice emits nothing: the bot would post the link twice and only
        remember one message, and an outbox retry after a lost response would do the
        same."""
        if self.share_token is not None:
            return None
        self.share_token = share_token
        return SharingEnabled(
            occurred_at=now or datetime.now(UTC),
            test_id=self.id,
            share_token=share_token,
            guild_id=self.guild_id,
            channel_id=self.channel_id,
            user_id=self.user_id,
        )

    def release_claim(self) -> None:
        """Lets the member back in from a new browser. Only the bot reaches this, from
        `/compasso-politico`, after the member proved who they are there."""
        self.claimed_at = None
        self.claim_cookie = None

    def disable_sharing(self, now: datetime | None = None) -> SharingDisabled | None:
        """Stopping twice is not an error, and emits nothing the second time."""
        if self.share_token is None:
            return None
        self.share_token = None
        return SharingDisabled(occurred_at=now or datetime.now(UTC), test_id=self.id)

    # ---- queries ------------------------------------------------------------

    @property
    def finished(self) -> bool:
        return self.finished_at is not None

    @property
    def sharing(self) -> bool:
        return self.share_token is not None

    @property
    def progress(self) -> tuple[int, int]:
        """Answered statements out of 62. The page indicator uses `page`, not this."""
        return len(self.answers), len(STATEMENTS)

    def resume(self) -> int:
        """The first unanswered statement, or the last one when all are done."""
        for statement in range(1, len(STATEMENTS) + 1):
            if statement not in self.answers:
                return statement
        return len(STATEMENTS)


def _started(test: CompassTest) -> TestStarted:
    return TestStarted(
        occurred_at=test.started_at,
        test_id=test.id,
        guild_id=test.guild_id,
        user_id=test.user_id,
        consent_at=test.consent_at,
    )
