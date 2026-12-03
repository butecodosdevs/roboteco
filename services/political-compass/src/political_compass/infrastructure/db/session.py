"""The engine and the session factory, built on first use.

Lazy on purpose: importing this module must not open a connection, so a test can set
`DATABASE_URL` after the import graph is in place (and `--help`, `alembic`, and the
layer lint all import modules without a database).
"""

from __future__ import annotations

from functools import lru_cache

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from political_compass.config import settings


def async_url(url: str) -> str:
    """`postgresql://` from the bot's `.env` becomes the async driver's URL here, in
    one place, instead of in every deployment file."""
    if url.startswith("postgresql+asyncpg://"):
        return url
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+asyncpg://", 1)
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+asyncpg://", 1)
    return url


@lru_cache(maxsize=1)
def sessions() -> async_sessionmaker[AsyncSession]:
    # `expire_on_commit=False`: the repository reads attributes off an aggregate
    # after its transaction closed.
    return async_sessionmaker(
        create_async_engine(async_url(settings().database_url), pool_pre_ping=True),
        expire_on_commit=False,
    )


async def dispose() -> None:
    if sessions.cache_info().currsize:
        await sessions().kw["bind"].dispose()
