"""The layering is a rule, not a convention, so a build fails when it is broken.

`domain` is the rules, `application` is the use cases, `infrastructure` is the only
layer that may speak SQL, `interfaces` the only one that may speak HTTP. A single
`from fastapi import ...` inside `domain/test/aggregate.py` would still pass every
other test in this suite — the code would simply get easier to write and harder to
change. This walks the real source and says no.
"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parents[2] / "src" / "political_compass"

#: What each layer is allowed to reach for: the standard library is always fine.
FORBIDDEN: dict[str, tuple[str, ...]] = {
    "domain": (
        "fastapi",
        "httpx",
        "sqlalchemy",
        "asyncpg",
        "alembic",
        "prometheus_client",
        "pydantic",
        "structlog",
    ),
    "application": (
        "fastapi",
        "httpx",
        "sqlalchemy",
        "asyncpg",
        "alembic",
        "prometheus_client",
        "uvicorn",
    ),
}

#: `application` may only import `domain` from inside the package.
ALLOWED_INTERNAL: dict[str, tuple[str, ...]] = {
    "domain": ("political_compass.domain",),
    "application": ("political_compass.domain", "political_compass.application"),
}


def modules(layer: str) -> list[Path]:
    return sorted((SRC / layer).rglob("*.py"))


def roots(path: Path) -> list[str]:
    """Every module the file imports, as `a.b.c`, without the relative dots."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    found: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            found.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            found.append(node.module)
    return found


@pytest.mark.parametrize("layer", sorted(FORBIDDEN))
def test_a_layer_does_not_import_the_one_above_it(layer: str) -> None:
    offenders = [
        f"{path.relative_to(SRC)} imports {module}"
        for path in modules(layer)
        for module in roots(path)
        if module.split(".")[0] in FORBIDDEN[layer]
    ]
    assert not offenders, "\n".join(offenders)


@pytest.mark.parametrize("layer", sorted(ALLOWED_INTERNAL))
def test_a_layer_only_reaches_down(layer: str) -> None:
    offenders = [
        f"{path.relative_to(SRC)} imports {module}"
        for path in modules(layer)
        for module in roots(path)
        if module.startswith("political_compass.")
        and not module.startswith(ALLOWED_INTERNAL[layer])
        and module != "political_compass"
    ]
    assert not offenders, "\n".join(offenders)


def test_the_domain_does_not_import_pydantic_even_indirectly() -> None:
    """Pydantic is the HTTP layer's own detail. A `BaseModel` in the aggregate would
    make the rules depend on a serialisation library — the exact coupling the layers
    exist to prevent."""
    offenders = [
        str(path.relative_to(SRC))
        for path in modules("domain")
        for module in roots(path)
        if module == "pydantic" or module.startswith("pydantic.")
    ]
    assert not offenders, "\n".join(offenders)
