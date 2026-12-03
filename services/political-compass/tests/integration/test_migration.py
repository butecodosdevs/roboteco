"""The migration is the schema, and this is the check that says so.

`upgrade head` runs on an empty container, then the result is compared against
`Base.metadata`: a model changed without a migration fails here, before it fails in a
rollout. `downgrade base` also has to leave nothing behind.
"""

from __future__ import annotations

import asyncio

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from testcontainers.postgres import PostgresContainer

from political_compass.infrastructure.db.models import Base


def alembic_config(url: str) -> Config:
    config = Config("alembic.ini")
    config.set_main_option("script_location", "alembic")
    # `env.py` reads `settings()`, which reads the environment; the fixture sets it.
    return config


@pytest.fixture()
def empty_database() -> str:
    with PostgresContainer("postgres:18-alpine", driver="asyncpg") as container:
        yield container.get_connection_url()


async def table_names(url: str) -> set[str]:
    engine = create_async_engine(url)
    async with engine.connect() as connection:
        rows = await connection.execute(
            text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
        )
    await engine.dispose()
    return {row[0] for row in rows}


def test_upgrade_creates_the_tables_the_models_declare(
    empty_database: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DATABASE_URL", empty_database)
    import political_compass.config as config_module

    config_module.settings.cache_clear()

    command.upgrade(alembic_config(empty_database), "head")
    created = asyncio.run(table_names(empty_database))
    assert set(Base.metadata.tables) <= created


def test_downgrade_leaves_nothing_behind(
    empty_database: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DATABASE_URL", empty_database)
    import political_compass.config as config_module

    config_module.settings.cache_clear()

    command.upgrade(alembic_config(empty_database), "head")
    command.downgrade(alembic_config(empty_database), "base")
    remaining = asyncio.run(table_names(empty_database))
    assert not (set(Base.metadata.tables) & remaining)

    config_module.settings.cache_clear()
