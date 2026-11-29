# political-compass

The Python service behind `/compasso-politico`. It owns the 62 statements, the
scoring formula, the tests members take and the live view their friends watch.

* `domain/` — the aggregate, the statements, the formula, the events. No I/O.
* `application/` — use cases and ports as `Protocol`s.
* `infrastructure/` — SQLAlchemy, the outbox dispatcher, the webhook client.
* `interfaces/` — FastAPI, Pydantic v2 schemas, structlog, Prometheus.

The two pages live in `web/political/` at the repository root and are served from a
ConfigMap, so a CSS edit needs no rebuild.

`docs/concepts/political-compass.md` in the repository root explains the
statements and the formula; `docs/operations/political-compass.md` covers deploy.
