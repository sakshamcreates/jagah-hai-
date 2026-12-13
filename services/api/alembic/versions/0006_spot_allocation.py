"""Add private vending spot inventory and allocation records."""

from alembic import op
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    Double,
    ForeignKey,
    Integer,
    Text,
    Uuid,
)

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "vending_spots",
        Column("code", Text, primary_key=True),
        Column("landmark", Text, nullable=False),
        Column("locality", Text, nullable=False),
        Column("latitude", Double, nullable=False),
        Column("longitude", Double, nullable=False),
        Column("footprint_width_cm", Integer, nullable=False),
        Column("footprint_depth_cm", Integer, nullable=False),
        Column("permitted_start", Integer, nullable=False),
        Column("permitted_end", Integer, nullable=False),
        Column("availability", Text, nullable=False),
        Column("authority_source", Text, nullable=False),
        Column("confirmed_on", Date),
        Column("is_demo", Boolean, nullable=False),
        CheckConstraint(
            "latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180",
            name="ck_vending_spots_coordinates",
        ),
        CheckConstraint(
            "footprint_width_cm > 0 AND footprint_depth_cm > 0",
            name="ck_vending_spots_dimensions",
        ),
        CheckConstraint(
            "permitted_start BETWEEN 0 AND 1439 AND permitted_end BETWEEN 0 AND 1439 AND permitted_start <> permitted_end",
            name="ck_vending_spots_hours",
        ),
        CheckConstraint(
            "availability IN ('confirmed','unverified','unavailable')",
            name="ck_vending_spots_availability",
        ),
        CheckConstraint(
            "availability <> 'confirmed' OR confirmed_on IS NOT NULL",
            name="ck_vending_spots_confirmed_date",
        ),
    )
    op.create_table(
        "spot_requests",
        Column("id", Uuid, primary_key=True),
        Column("created_by", Uuid, ForeignKey("surveyor_accounts.id"), nullable=False),
        Column("vendor_label", Text, nullable=False),
        Column("preferred_locality", Text, nullable=False),
        Column("current_location", Text, nullable=False),
        Column("stall_width_cm", Integer, nullable=False),
        Column("stall_depth_cm", Integer, nullable=False),
        Column("requested_start", Integer, nullable=False),
        Column("requested_end", Integer, nullable=False),
        Column("vendor_consent", Boolean, nullable=False),
        Column("report_consent", Boolean, nullable=False),
        Column("status", Text, nullable=False, server_default="requested"),
        Column("recommended_code", Text, ForeignKey("vending_spots.code")),
        Column("evidence_case_id", Uuid, ForeignKey("vending_cases.id"), unique=True),
        Column("submitted_on", Date),
        Column("submission_channel", Text),
        Column("submission_reference", Text),
        Column("decision_id", Integer),
        CheckConstraint("vendor_consent", name="ck_spot_requests_consent"),
        CheckConstraint(
            "stall_width_cm > 0 AND stall_depth_cm > 0",
            name="ck_spot_requests_dimensions",
        ),
        CheckConstraint(
            "requested_start BETWEEN 0 AND 1439 AND requested_end BETWEEN 0 AND 1439 AND requested_start <> requested_end",
            name="ck_spot_requests_hours",
        ),
        CheckConstraint(
            "status IN ('requested','recommended','submitted','allotted','more_evidence','rejected','alternative_offered')",
            name="ck_spot_requests_status",
        ),
    )
    op.create_table(
        "spot_decisions",
        Column("id", Integer, primary_key=True),
        Column("request_id", Uuid, ForeignKey("spot_requests.id"), nullable=False),
        Column("recorded_by", Uuid, ForeignKey("surveyor_accounts.id"), nullable=False),
        Column("outcome", Text, nullable=False),
        Column("decision_on", Date, nullable=False),
        Column("authority", Text, nullable=False),
        Column("official_reference", Text, nullable=False),
        Column("spot_code", Text, ForeignKey("vending_spots.code")),
        Column("landmark", Text),
        Column("locality", Text),
        Column("approved_start", Integer),
        Column("approved_end", Integer),
        Column("conditions", Text, nullable=False),
        Column("certificate_reference", Text, nullable=False),
        CheckConstraint(
            "outcome IN ('allotted','more_evidence','rejected','alternative_offered')",
            name="ck_spot_decisions_outcome",
        ),
        CheckConstraint(
            "outcome <> 'allotted' OR (spot_code IS NOT NULL AND landmark IS NOT NULL AND locality IS NOT NULL "
            "AND official_reference <> '' AND approved_start IS NOT NULL AND approved_end IS NOT NULL "
            "AND approved_start BETWEEN 0 AND 1439 AND approved_end BETWEEN 0 AND 1439 AND approved_start <> approved_end)",
            name="ck_spot_decisions_allotted",
        ),
    )
    op.create_index("ix_spot_decisions_spot_code", "spot_decisions", ["spot_code"])
    op.create_foreign_key(
        "fk_spot_requests_decision",
        "spot_requests",
        "spot_decisions",
        ["decision_id"],
        ["id"],
    )


def downgrade() -> None:
    op.drop_constraint("fk_spot_requests_decision", "spot_requests", type_="foreignkey")
    op.drop_table("spot_decisions")
    op.drop_table("spot_requests")
    op.drop_table("vending_spots")
