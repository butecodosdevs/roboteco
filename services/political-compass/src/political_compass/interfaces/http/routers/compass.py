"""The six routes, and the one cookie that makes a private link single-use.

The page calls `GET /api/own/{edit_token}` first: a 404 means "no test yet, show the
notice". Nothing is written until `POST /api/start/{edit_token}`, which is where the
consent lives and where the row is born.

Errors travel as codes the page translates: `not_found`, `not_your_token`, `finished`.
"""

from __future__ import annotations

import json
from typing import Annotated, Final

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request, Response

from political_compass.application.commands import (
    AcceptNotice,
    AnswerStatement,
    DeleteTest,
    DisableSharing,
    EnableSharing,
    ReclaimTest,
    new_token,
)
from political_compass.application.queries import GetOwnTest, GetWatchView, own_view
from political_compass.domain.statements import PAGE_COUNT, STATEMENTS
from political_compass.domain.test import CompassTest, NotYourToken, TestFinishedError
from political_compass.infrastructure.bus.webhook import (
    SIGNATURE_HEADER,
    TIMESTAMP_HEADER,
)
from political_compass.infrastructure.bus.webhook import verify as verify_signature
from political_compass.infrastructure.db.repositories import SqlTestRepository
from political_compass.interfaces import metrics
from political_compass.interfaces.http.schemas import AnswerBody
from political_compass.invite import BadInvite, verify

logger: Final = structlog.get_logger()

#: HttpOnly and path-scoped: the page never reads it, and it does not travel to `/`.
CLAIM_COOKIE: Final = "compass_claim"
COOKIE_PATH: Final = "/political"
COOKIE_MAX_AGE: Final = 30 * 24 * 60 * 60

router: Final = APIRouter(prefix="/political/api")


def repository(request: Request) -> SqlTestRepository:
    return request.app.state.repository  # type: ignore[no-any-return]


Repo = Annotated[SqlTestRepository, Depends(repository)]


def _claim(request: Request) -> str:
    return request.cookies.get(CLAIM_COOKIE, "")


def _is_bot(request: Request, body: bytes) -> bool:
    return verify_signature(
        request.app.state.invite_secret,
        request.headers.get(TIMESTAMP_HEADER),
        body,
        request.headers.get(SIGNATURE_HEADER),
    )


def _set_claim(response: Response, cookie: str, request: Request) -> None:
    response.set_cookie(
        CLAIM_COOKIE,
        cookie,
        max_age=COOKIE_MAX_AGE,
        path=COOKIE_PATH,
        httponly=True,
        samesite="lax",
        # `Secure` only when the request arrived over TLS. A hard-coded `Secure` makes
        # the claim cookie silently vanish in local dev, and the claim is what makes
        # the link single-use — losing it turns the second browser into the owner.
        secure=request.url.scheme == "https",
    )


def _invite(edit_token: str, request: Request) -> tuple[str, str, str]:
    """Unpacks the signed invite. A bad signature is a 404, not a 400: saying which
    part failed would be an oracle, and a token nobody minted did not exist."""
    try:
        invite = verify(request.app.state.invite_secret, edit_token)
    except BadInvite as error:
        raise HTTPException(404, "not_found") from error
    return invite.guild_id, invite.user_id, invite.channel_id


@router.get("/catalogue")
async def catalogue() -> dict[str, object]:
    """The 62 sentences, once. They are not secret; the answers are."""
    return {
        "page_count": PAGE_COUNT,
        "statements": [{"id": s.id, "text": s.text, "page": s.page} for s in STATEMENTS],
        "pages": [
            [s.id for s in STATEMENTS if s.page == page] for page in range(1, PAGE_COUNT + 1)
        ],
    }


@router.get("/own/{edit_token}")
async def own(edit_token: str, request: Request, repo: Repo) -> dict[str, object]:
    try:
        return await GetOwnTest(repo)(edit_token=edit_token, cookie=_claim(request))
    except LookupError as error:
        raise HTTPException(404, "not_found") from error
    except NotYourToken as error:
        # 403, not 410: the test still exists, this browser just is not the one that
        # owns it. 410 would say it is gone for good and the member cannot come back.
        raise HTTPException(403, "not_your_token") from error


@router.post("/start/{edit_token}")
async def start(
    edit_token: str, request: Request, response: Response, repo: Repo
) -> dict[str, object]:
    guild_id, user_id, channel_id = _invite(edit_token, request)

    # A random claim, generated once and then carried in the cookie. Never derived
    # from the token or the ids: both are in the URL, so either would let a second
    # browser compute the claim and answer on someone else's test.
    cookie = _claim(request) or new_token()
    try:
        test: CompassTest = await AcceptNotice(repo)(
            edit_token=edit_token,
            guild_id=guild_id,
            user_id=user_id,
            channel_id=channel_id,
            cookie=cookie,
        )
    except NotYourToken as error:
        raise HTTPException(403, "not_your_token") from error
    _set_claim(response, cookie, request)
    metrics.tests_started.labels(guild_id=guild_id).inc()
    logger.info("test_accepted", test_id=test.id, guild_id=guild_id, user_id=user_id)
    return own_view(test)


@router.post("/test/{edit_token}")
async def answer(
    edit_token: str, body: AnswerBody, request: Request, repo: Repo
) -> dict[str, object]:
    try:
        test, finished = await AnswerStatement(repo)(
            edit_token=edit_token,
            cookie=_claim(request),
            statement_id=body.statement_id,
            answer=body.answer,
            duration_ms=body.duration_ms,
        )
    except LookupError as error:
        raise HTTPException(404, "not_found") from error
    except NotYourToken as error:
        raise HTTPException(403, "not_your_token") from error
    except TestFinishedError as error:
        raise HTTPException(409, "finished") from error

    metrics.statement_duration.observe(body.duration_ms / 1000)
    if finished:
        metrics.tests_finished.labels(guild_id=test.guild_id).inc()
        logger.info("test_finished", test_id=test.id)
    return own_view(test)


@router.post("/share/{edit_token}")
async def share(edit_token: str, request: Request, repo: Repo) -> dict[str, object]:
    try:
        _, share_token = await EnableSharing(repo)(
            edit_token=edit_token, cookie=_claim(request)
        )
    except LookupError as error:
        raise HTTPException(404, "not_found") from error
    except NotYourToken as error:
        raise HTTPException(403, "not_your_token") from error

    metrics.shares_enabled.inc()
    return {
        "share_token": share_token,
        "watch_url": f"{request.app.state.public_url}/watch.html?t={share_token}",
    }


@router.delete("/share/{edit_token}")
async def unshare(edit_token: str, request: Request, repo: Repo) -> dict[str, object]:
    try:
        await DisableSharing(repo)(edit_token=edit_token, cookie=_claim(request))
    except LookupError as error:
        raise HTTPException(404, "not_found") from error
    except NotYourToken as error:
        raise HTTPException(403, "not_your_token") from error
    return {"sharing": False}


@router.get("/watch/{share_token}")
async def watch(share_token: str, repo: Repo) -> dict[str, object]:
    """Anonymous by design: the share token is the only credential, and stopping the
    sharing nulls it, so a revoked link is a 404 and the page says so."""
    metrics.watch_active.inc()
    try:
        view = await GetWatchView(repo)(share_token=share_token)
    finally:
        metrics.watch_active.dec()
    if view is None:
        raise HTTPException(404, "not_found")
    return view


@router.post("/reclaim")
async def reclaim(request: Request, repo: Repo) -> dict[str, object]:
    """What `/compasso-politico` reaches before handing the link over again.

    The invite never changes and the claim cookie expires, so without this a member
    locked out of their own test stays locked out. Signed by the bot for the same
    reason as `/erase`: only the bot can say "this member really is this member".
    """
    body = await request.body()
    if not _is_bot(request, body):
        raise HTTPException(401, "bad_signature")

    try:
        edit_token = str(json.loads(body)["edit_token"])
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(400, "invalid_body") from error

    released = await ReclaimTest(repo)(edit_token=edit_token)
    logger.info("test_reclaimed", released=released)
    return {"released": released}


@router.post("/erase")
async def erase(request: Request, repo: Repo) -> dict[str, object]:
    """What the bot's `onUserErase` reaches. Signed by the bot, because this deletes
    data and an unauthenticated delete endpoint is a way to delete anybody's test.

    The payload is read raw: the signature is over the bytes, so re-serialising the
    parsed JSON would break the check the bot just performed on its side.
    """
    body = await request.body()
    if not _is_bot(request, body):
        raise HTTPException(401, "bad_signature")

    try:
        payload = json.loads(body)
        raw_user = payload.get("user_id")
        user_id = None if raw_user in (None, "") else str(raw_user)
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(400, "invalid_body") from error
    guild = payload.get("guild_id")
    guild_id = None if guild in (None, "") else str(guild)
    if guild_id is None and user_id is None:
        raise HTTPException(400, "invalid_body")

    removed = await DeleteTest(repo)(guild_id=guild_id, user_id=user_id)
    logger.info("tests_erased", user_id=user_id, guild_id=guild_id, removed=removed)
    return {"removed": removed}


__all__: Final = ["router"]
