"""Add observation verification and vending cases."""

from alembic import op
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Text,
    Uuid,
    false,
)

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "observation_reviews",
        Column(
            "observation_id",
            Uuid,
            ForeignKey("observations.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        Column("category", Text, nullable=False),
        Column("note", Text, nullable=False),
        Column("verified_by", Uuid, ForeignKey("surveyor_accounts.id"), nullable=False),
        Column("verified_at", DateTime(timezone=True), nullable=False),
        Column("redacted_photo_key", Uuid),
        Column("redacted_by", Uuid, ForeignKey("surveyor_accounts.id")),
        Column("redacted_at", DateTime(timezone=True)),
        CheckConstraint(
            "category IN ('vending_stall','parked_vehicle','fixed_obstruction','temporary_obstruction','no_obstruction','cause_unclear')",
            name="ck_observation_reviews_category",
        ),
        CheckConstraint(
            "num_nonnulls(redacted_photo_key, redacted_by, redacted_at) IN (0, 3)",
            name="ck_observation_reviews_redaction",
        ),
    )
    op.create_table(
        "vending_cases",
        Column("id", Uuid, primary_key=True),
        Column("created_by", Uuid, ForeignKey("surveyor_accounts.id"), nullable=False),
        Column("proposed_location", Text, nullable=False),
        Column("spot_type", Text, nullable=False),
        Column("stall_width_cm", Integer, nullable=False),
        Column("stall_depth_cm", Integer, nullable=False),
        Column("placement", Text, nullable=False),
        Column("vending_hours", Text, nullable=False),
        Column("vendor_consent", Boolean, nullable=False),
        Column("is_demo", Boolean, nullable=False, server_default=false()),
        Column("assessment", Text, nullable=False),
        Column("assessment_reason", Text, nullable=False),
        Column("evidence_gaps", Text, nullable=False),
        Column("status", Text, nullable=False, server_default="draft"),
        Column("submitted_on", Date),
        Column("submission_channel", Text),
        Column("submission_reference", Text),
        Column("response_on", Date),
        Column("authority_response", Text),
        Column("authority_reference", Text),
        CheckConstraint(
            "spot_type IN ('current','alternative')", name="ck_vending_cases_spot_type"
        ),
        CheckConstraint(
            "stall_width_cm > 0 AND stall_depth_cm > 0",
            name="ck_vending_cases_dimensions",
        ),
        CheckConstraint(
            "assessment IN ('needs_more_evidence','supports_layout','does_not_support')",
            name="ck_vending_cases_assessment",
        ),
        CheckConstraint(
            "status IN ('draft','ready_to_submit','submitted','response_recorded')",
            name="ck_vending_cases_status",
        ),
    )
    op.create_table(
        "case_observations",
        Column(
            "case_id",
            Uuid,
            ForeignKey("vending_cases.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        Column(
            "observation_id",
            Uuid,
            ForeignKey("observation_reviews.observation_id"),
            primary_key=True,
        ),
        Column("reading_kind", Text, nullable=False),
        CheckConstraint(
            "reading_kind IN ('existing_stall','proposed_layout','background')",
            name="ck_case_observations_reading_kind",
        ),
    )


def downgrade() -> None:
    op.execute(
        "UPDATE observations SET public_photo_url = NULL "
        "WHERE public_photo_url LIKE '/api/v1/public-photos/%'"
    )
    op.drop_table("case_observations")
    op.drop_table("vending_cases")
    op.drop_table("observation_reviews")
