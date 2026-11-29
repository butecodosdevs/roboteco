"""The schema, hand-written: two tables and their indexes.

Generated against the models and then checked by `tests/integration/test_migration.py`,
which runs `upgrade head` on an empty container and diffs the result against
`Base.metadata` — a migration that drifts from the models fails there, not in production.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001_compass"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "compass_tests",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("guild_id", sa.String(32), nullable=False),
        sa.Column("user_id", sa.String(32), nullable=False),
        sa.Column("channel_id", sa.String(32), nullable=False),
        # Signed invite, so Text: the signature makes it longer than 64 chars.
        sa.Column("edit_token", sa.Text(), nullable=False),
        sa.Column("share_token", sa.String(64), nullable=True),
        sa.Column("page", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("current_statement", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("answers", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("durations", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("economic", sa.Float(), nullable=True),
        sa.Column("social", sa.Float(), nullable=True),
        # Not nullable, and that is the consent rule: no row without an Accept.
        sa.Column("consent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("claim_cookie", sa.String(64), nullable=True),
    )
    op.create_index("ix_compass_tests_guild_id", "compass_tests", ["guild_id"])
    op.create_index("ix_compass_tests_user_id", "compass_tests", ["user_id"])
    op.create_index("ix_compass_tests_edit_token", "compass_tests", ["edit_token"], unique=True)
    op.create_index(
        "ix_compass_tests_share_token", "compass_tests", ["share_token"], unique=True
    )

    op.create_table(
        "compass_outbox",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("event", sa.String(64), nullable=False),
        sa.Column("payload", postgresql.JSONB(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_error", sa.Text(), nullable=True),
    )
    op.create_index("ix_compass_outbox_event", "compass_outbox", ["event"])
    op.create_index(
        "ix_compass_outbox_pending",
        "compass_outbox",
        ["id"],
        postgresql_where=sa.text("delivered_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_table("compass_outbox")
    op.drop_table("compass_tests")
