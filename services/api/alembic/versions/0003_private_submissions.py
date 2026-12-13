"""Add surveyor accounts, sessions and private observation submissions."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "surveyor_accounts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("email", sa.Text(), nullable=False, unique=True),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False, server_default="surveyor"),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.create_table(
        "surveyor_sessions",
        sa.Column("token_hash", sa.Text(), primary_key=True),
        sa.Column(
            "account_id",
            sa.Uuid(),
            sa.ForeignKey("surveyor_accounts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_surveyor_sessions_expires_at", "surveyor_sessions", ["expires_at"]
    )
    op.add_column("observations", sa.Column("surveyor_id", sa.Uuid()))
    op.add_column("observations", sa.Column("submission_id", sa.Uuid()))
    op.add_column("observations", sa.Column("submission_digest", sa.Text()))
    op.add_column("observations", sa.Column("private_photo_key", sa.Uuid()))
    op.add_column("observations", sa.Column("private_photo_content_type", sa.Text()))
    op.create_foreign_key(
        "observations_surveyor_id_fkey",
        "observations",
        "surveyor_accounts",
        ["surveyor_id"],
        ["id"],
    )
    op.create_unique_constraint(
        "uq_observations_surveyor_submission",
        "observations",
        ["surveyor_id", "submission_id"],
    )
    op.create_check_constraint(
        "ck_observations_submission_fields",
        "observations",
        "num_nonnulls(surveyor_id, submission_id, submission_digest, "
        "private_photo_key, private_photo_content_type) IN (0, 5)",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_observations_submission_fields", "observations", type_="check"
    )
    op.drop_constraint(
        "uq_observations_surveyor_submission", "observations", type_="unique"
    )
    op.drop_constraint(
        "observations_surveyor_id_fkey", "observations", type_="foreignkey"
    )
    for column in (
        "private_photo_content_type",
        "private_photo_key",
        "submission_digest",
        "submission_id",
        "surveyor_id",
    ):
        op.drop_column("observations", column)
    op.drop_table("surveyor_sessions")
    op.drop_table("surveyor_accounts")
