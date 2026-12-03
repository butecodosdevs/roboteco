"""Domain events.

Plain frozen dataclasses: the domain layer knows nothing about JSON, SQL or HTTP.
The infrastructure decides how they are serialised for the outbox and the webhook.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Any, Final


@dataclass(frozen=True, slots=True)
class DomainEvent:
    """Base class: every event carries its own name and when it happened."""

    occurred_at: datetime

    @property
    def name(self) -> str:
        return type(self).__name__

    def payload(self) -> dict[str, Any]:
        """JSON-ready body: `occurred_at` is metadata, and any datetime field is
        rendered as ISO 8601 because the payload goes into a JSONB column."""
        body = asdict(self)
        body.pop("occurred_at", None)
        return {
            key: (value.isoformat() if isinstance(value, datetime) else value)
            for key, value in body.items()
        }


@dataclass(frozen=True, slots=True)
class TestStarted(DomainEvent):
    test_id: str
    guild_id: str
    user_id: str
    consent_at: datetime


@dataclass(frozen=True, slots=True)
class StatementAnswered(DomainEvent):
    test_id: str
    statement_id: int
    answer: int
    duration_ms: int


@dataclass(frozen=True, slots=True)
class TestFinished(DomainEvent):
    test_id: str
    economic: float
    social: float


@dataclass(frozen=True, slots=True)
class SharingEnabled(DomainEvent):
    test_id: str
    share_token: str
    guild_id: str
    channel_id: str
    user_id: str


@dataclass(frozen=True, slots=True)
class SharingDisabled(DomainEvent):
    test_id: str


#: The two events the bot acts on, in the order the webhook may carry them.
SHARING_EVENTS: Final[tuple[str, ...]] = ("SharingEnabled", "SharingDisabled")
