"""The ASGI app: routers, the static mount, the three health endpoints.

`/healthz` and `/readyz` are separate on purpose — liveness must not fail because the
database is slow, or a rolling update turns into a crash loop.
"""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from political_compass.config import settings
from political_compass.infrastructure.bus.dispatcher import OutboxDispatcher
from political_compass.infrastructure.bus.webhook import WebhookClient
from political_compass.infrastructure.db import session
from political_compass.infrastructure.db.repositories import SqlTestRepository
from political_compass.interfaces import metrics
from political_compass.interfaces.http.routers.compass import router

logger = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    task: asyncio.Task[None] | None = None
    if app.state.dispatcher_webhook:
        factory = session.sessions()
        webhook = WebhookClient(
            settings().webhook_url,  # type: ignore[arg-type]
            settings().webhook_secret,  # type: ignore[arg-type]
        )
        dispatcher = OutboxDispatcher(factory, webhook)
        task = asyncio.create_task(dispatcher.run_forever(), name="compass-outbox")
    logger.info("service_started", webhook=app.state.dispatcher_webhook)
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        await session.dispose()
        logger.info("service_stopped")


def create_app(*, dispatcher_webhook: bool | None = None) -> FastAPI:
    """`dispatcher_webhook=False` keeps the outbox loop out of tests: the tests read
    the table instead of waiting for a poll interval."""
    if not settings().invite_secret:
        # Without the key every invite fails to verify, which looks like "no tests
        # exist" instead of "misconfigured". Refusing to start says which it is.
        raise RuntimeError("COMPASS_INVITE_SECRET is required")
    app = FastAPI(title="political-compass", lifespan=lifespan, docs_url=None, redoc_url=None)
    app.state.sessions = session.sessions()
    app.state.repository = SqlTestRepository(app.state.sessions)
    app.state.invite_secret = settings().invite_secret
    app.state.public_url = settings().public_url
    app.state.dispatcher_webhook = (
        settings().webhook_enabled if dispatcher_webhook is None else dispatcher_webhook
    )

    @app.middleware("http")
    async def observe(request: Request, call_next: object) -> Response:
        started = time.perf_counter()
        response: Response = await call_next(request)  # type: ignore[operator]
        label = getattr(request.scope.get("route"), "path", request.url.path)
        metrics.http_requests.labels(
            route=label, method=request.method, status=str(response.status_code)
        ).inc()
        logger.info(
            "request",
            route=label,
            method=request.method,
            status=response.status_code,
            duration_ms=round((time.perf_counter() - started) * 1000, 2),
        )
        return response

    app.include_router(router)

    @app.get("/healthz")
    async def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/readyz")
    async def readyz() -> Response:
        try:
            async with app.state.sessions() as active:
                await active.execute(text("SELECT 1"))
        except Exception:
            logger.warning("readiness_failed")
            return JSONResponse({"status": "unavailable"}, status_code=503)
        return JSONResponse({"status": "ok"})

    @app.get("/metrics")
    async def prometheus() -> Response:
        return Response(metrics.render(), media_type="text/plain; version=0.0.4")

    # Mounted last: `/political/api` is a router, `/political` is files. `html=True`
    # makes `/political/` answer with `index.html`, which is why the pages are plain
    # files and a CSS edit is a ConfigMap swap.
    app.mount(
        "/political",
        StaticFiles(directory=settings().web_dir, html=True, check_dir=False),
        name="political",
    )
    return app
