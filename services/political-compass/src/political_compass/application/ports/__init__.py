"""Ports: what the application layer needs from the outside world.

`Protocol`s and not base classes, so the application layer imports no SQLAlchemy and
a fake in a test is just an object with the right shape.

`save` takes the events on purpose: the outbox row and the state change are written
in the same transaction, which is what makes the outbox transactional instead of a
queue somebody remembered to feed.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol

from political_compass.domain.events import DomainEvent
from political_compass.domain.test import CompassTest


class TestRepository(Protocol):
    """Persistence for the aggregate. One aggregate per call, no partial loads."""

    async def add(self, test: CompassTest, events: Sequence[DomainEvent]) -> None: ...

    async def by_edit_token(self, edit_token: str) -> CompassTest | None: ...

    async def save(self, test: CompassTest, events: Sequence[DomainEvent]) -> None:
        """Persists the current state and appends the events to the outbox."""
        ...

    async def delete_for_user(self, guild_id: str | None, user_id: str) -> int:
        """Every test this member made, in one guild or in all of them (`None`)."""
        ...


class WatchView(Protocol):
    """The read model a spectator polls. A single SELECT, no aggregate loaded."""

    async def watch_view(self, share_token: str) -> dict[str, object] | None: ...
