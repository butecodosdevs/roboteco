# A python image that runs the political compass service. Two processes in one
# image, because they must be the same code: the container runs
# `python -m political_compass`, and the initContainer runs `alembic upgrade head`
# from the same layer. A separate migration image would be a second thing to keep
# in sync with `alembic/versions/`.
#
# `uv` and not `pip`: the lockfile is the contract (`uv.lock` is committed), and
# `--frozen` makes a lock that disagrees with `pyproject.toml` a build failure
# instead of a silently different environment.
FROM python:3.14-slim

COPY --from=ghcr.io/astral-sh/uv:0.10.9 /uv /bin/uv

ENV PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

COPY pyproject.toml uv.lock README.md ./
COPY alembic.ini ./
COPY alembic ./alembic
COPY src ./src
# No `web/`: the pages come from the `political-compass-web` ConfigMap, so an edit
# to `services/political-compass/web/` is an ArgoCD sync, not a rebuild.
# `COMPASS_WEB_DIR` points at the mount.
RUN uv sync --frozen --no-dev

# The same uid the bot runs as, so a shared PVC or a shared Postgres role cannot
# produce a permission surprise later.
RUN useradd --uid 1000 --create-home --shell /usr/sbin/nologin compass \
    && chown -R compass:compass /app
USER compass

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=3).status == 200 else 1)"

CMD ["python", "-m", "political_compass"]
