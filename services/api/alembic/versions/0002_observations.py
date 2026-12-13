"""Create observations for existing survey points."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "observations",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "survey_point_id",
            sa.Integer(),
            sa.ForeignKey("survey_points.id"),
            nullable=False,
        ),
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_slot", sa.Text(), nullable=False),
        sa.Column("usable_width_cm", sa.Integer()),
        sa.Column("public_photo_url", sa.Text()),
        sa.Column("blockage_label", sa.Text()),
        sa.Column(
            "publication_status", sa.Text(), nullable=False, server_default="pending"
        ),
        sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.CheckConstraint(
            "time_slot IN ('morning', 'evening')", name="ck_observations_slot"
        ),
        sa.CheckConstraint("usable_width_cm >= 0", name="ck_observations_width"),
        sa.CheckConstraint(
            "publication_status IN ('pending', 'published')",
            name="ck_observations_status",
        ),
    )
    op.create_index(
        "ix_observations_published_point_capture",
        "observations",
        ["survey_point_id", "captured_at"],
        postgresql_where=sa.text("publication_status = 'published'"),
    )


def downgrade() -> None:
    op.drop_table("observations")
