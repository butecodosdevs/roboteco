"""Shared fixtures for the tests that need Postgres: the real container, the real
schema, the real app.

No SQLite. The service uses `JSONB` and `FOR UPDATE SKIP LOCKED`, so a test on SQLite
would pass while production broke — which makes it a useless test.

These fixtures live here and not in `tests/unit/conftest.py` because the unit tests do
not use them: they import this directory's `conftest.py` either way, and a container
that starts for a pure-arithmetic test is Docker on the critical path of a check that
never touches it.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Iterator
from typing import Any

import httpx
import pytest
from testcontainers.postgres import PostgresContainer

INVITE_SECRET = "test-invite-secret"


@pytest.fixture(scope="session")
def postgres() -> Iterator[str]:
    with PostgresContainer("postgres:18-alpine", driver="asyncpg") as container:
        yield container.get_connection_url()


@pytest.fixture(scope="session")
def schema(postgres: str) -> str:
    """Creates the tables once per session from the real models.

    Alembic has its own test; the rest of the suite should not fail because a
    migration file is one commit behind the models.
    """
    import asyncio

    from sqlalchemy.ext.asyncio import create_async_engine

    from political_compass.infrastructure.db.models import Base

    async def create() -> None:
        engine = create_async_engine(postgres)
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        await engine.dispose()

    asyncio.run(create())
    return postgres


@pytest.fixture()
def clean(schema: str) -> str:
    """Each test starts from empty tables. The schema is created once per session;
    the data is not shared, because an outbox assertion that counts rows would
    otherwise see the previous test's events.

    Opt-in, not `autouse`: see the module docstring.
    """
    import asyncio

    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    async def truncate() -> None:
        engine = create_async_engine(schema)
        async with engine.begin() as connection:
            await connection.execute(text("TRUNCATE compass_tests, compass_outbox"))
        await engine.dispose()

    asyncio.run(truncate())
    return schema


@pytest.fixture()
def app_env(clean: str, monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    monkeypatch.setenv("DATABASE_URL", clean)
    monkeypatch.setenv("COMPASS_INVITE_SECRET", INVITE_SECRET)
    monkeypatch.setenv("COMPASS_PUBLIC_URL", "http://testserver/political")
    monkeypatch.delenv("BOT_WEBHOOK_URL", raising=False)
    monkeypatch.delenv("BOT_WEBHOOK_SECRET", raising=False)

    import political_compass.config as config_module
    import political_compass.infrastructure.db.session as session_module

    # Both cache at import time; each test gets a clean read of the environment.
    config_module.settings.cache_clear()
    session_module.sessions.cache_clear()
    yield clean
    config_module.settings.cache_clear()
    session_module.sessions.cache_clear()


@pytest.fixture()
async def client(app_env: str) -> AsyncIterator[httpx.AsyncClient]:
    """The whole ASGI app over an in-process transport: no port, no uvicorn."""
    from political_compass.interfaces.http.app import create_app

    app = create_app(dispatcher_webhook=False)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
        yield http


@pytest.fixture()
def invite() -> str:
    from political_compass.invite import mint

    return mint(
        INVITE_SECRET,
        guild_id="100000000000000001",
        user_id="200000000000000001",
        channel_id="300000000000000001",
    )


def all_on_the_agree_side() -> list[dict[str, Any]]:
    from political_compass.domain.statements import STATEMENTS

    return [
        {
            "statement_id": statement.id,
            "answer": 1 if statement.agree == "+" else 4,
            "duration_ms": 1500,
        }
        for statement in STATEMENTS
    ]
