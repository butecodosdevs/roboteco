"""uvicorn entry point. `python -m political_compass` is the container command."""

from __future__ import annotations

import uvicorn

from political_compass.interfaces.logging import configure_logging


def main() -> None:
    configure_logging()
    uvicorn.run(
        "political_compass.interfaces.http.app:create_app",
        factory=True,
        host="0.0.0.0",  # noqa: S104 - inside the cluster; the Ingress is the edge
        port=8000,
        log_config=None,
        access_log=False,  # the middleware already logs one line per request
        proxy_headers=True,
    )


if __name__ == "__main__":
    main()
