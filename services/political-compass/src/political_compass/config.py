"""Settings, read once from the environment.

A missing `DATABASE_URL` is a crash at startup, not a 500 on the first request: a
service that runs without its database is worse than one that refuses to start.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from typing import Final

#: Default page mount inside the container; the ConfigMap is mounted here.
DEFAULT_WEB_DIR: Final = "/app/web"


@dataclass(frozen=True, slots=True)
class Settings:
    database_url: str
    web_dir: str
    public_url: str
    invite_secret: str
    webhook_url: str | None
    webhook_secret: str | None
    log_format: str

    @property
    def webhook_enabled(self) -> bool:
        return bool(self.webhook_url and self.webhook_secret)


@lru_cache(maxsize=1)
def settings() -> Settings:
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL is required")
    return Settings(
        database_url=database_url,
        web_dir=os.environ.get("COMPASS_WEB_DIR", DEFAULT_WEB_DIR),
        public_url=os.environ.get("COMPASS_PUBLIC_URL", "http://127.0.0.1:8000/political"),
        # Empty when unset: a migration does not need it, and `create_app` refuses
        # to start without it rather than accepting unsigned invites.
        invite_secret=os.environ.get("COMPASS_INVITE_SECRET", ""),
        webhook_url=os.environ.get("BOT_WEBHOOK_URL"),
        webhook_secret=os.environ.get("BOT_WEBHOOK_SECRET"),
        log_format=os.environ.get("LOG_FORMAT", "console"),
    )
