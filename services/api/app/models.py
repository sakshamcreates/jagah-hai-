from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    Double,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    Table,
    Text,
    UniqueConstraint,
    Uuid,
    false,
    text,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB

metadata = MetaData()

# WGS84 line coordinates in GeoJSON order: [[longitude, latitude], ...].
corridors = Table(
    "corridors",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("name", Text, nullable=False),
    Column("road_side", Text, nullable=False),
    Column("geometry_coordinates", JSONB, nullable=False),
    Column("is_demo", Boolean, nullable=False, server_default=false()),
    CheckConstraint(
        """geometry_coordinates @?
            'strict $ ? (@.type() == "array" && @.size() >= 2)'
        AND NOT (geometry_coordinates @?
            'strict $[*] ? (@.type() != "array" || @.size() != 2)')
        AND NOT (geometry_coordinates @?
            'strict $[*][*] ? (@.type() != "number")')
        AND NOT (geometry_coordinates @?
            'strict $[*] ? (@[0] < -180 || @[0] > 180 || @[1] < -90 || @[1] > 90)')""",
        name="ck_corridors_geometry_coordinates",
    ),
)

survey_points = Table(
    "survey_points",
    metadata,
    Column("id", Integer, primary_key=True),
    Column("corridor_id", Uuid, ForeignKey("corridors.id"), nullable=False),
    Column("point_code", Text, nullable=False),
    Column("sequence", Integer, nullable=False),
    Column("latitude", Double, nullable=False),
    Column("longitude", Double, nullable=False),
    Column("landmark", Text, nullable=False),
    UniqueConstraint(
        "corridor_id", "point_code", name="uq_survey_points_corridor_code"
    ),
    UniqueConstraint(
        "corridor_id", "sequence", name="uq_survey_points_corridor_sequence"
    ),
    CheckConstraint("sequence > 0", name="ck_survey_points_sequence"),
    CheckConstraint("latitude BETWEEN -90 AND 90", name="ck_survey_points_latitude"),
    CheckConstraint(
        "longitude BETWEEN -180 AND 180", name="ck_survey_points_longitude"
    ),
)

surveyor_accounts = Table(
    "surveyor_accounts",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("email", Text, nullable=False, unique=True),
    Column("password_hash", Text, nullable=False),
    Column("role", Text, nullable=False, server_default="surveyor"),
    Column("active", Boolean, nullable=False, server_default=true()),
)

surveyor_sessions = Table(
    "surveyor_sessions",
    metadata,
    Column("token_hash", Text, primary_key=True),
    Column(
        "account_id",
        Uuid,
        ForeignKey("surveyor_accounts.id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Index("ix_surveyor_sessions_expires_at", "expires_at"),
)

observations = Table(
    "observations",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("survey_point_id", Integer, ForeignKey("survey_points.id"), nullable=False),
    Column("captured_at", DateTime(timezone=True), nullable=False),
    Column("time_slot", Text, nullable=False),
    Column("usable_width_cm", Integer),
    Column("public_photo_url", Text),
    Column("blockage_label", Text),
    Column("publication_status", Text, nullable=False, server_default="pending"),
    Column("is_demo", Boolean, nullable=False, server_default=false()),
    Column("surveyor_id", Uuid, ForeignKey("surveyor_accounts.id")),
    Column("submission_id", Uuid),
    Column("submission_digest", Text),
    Column("private_photo_key", Uuid),
    Column("private_photo_content_type", Text),
    UniqueConstraint(
        "surveyor_id", "submission_id", name="uq_observations_surveyor_submission"
    ),
    CheckConstraint(
        "num_nonnulls(surveyor_id, submission_id, submission_digest, "
        "private_photo_key, private_photo_content_type) IN (0, 5)",
        name="ck_observations_submission_fields",
    ),
    CheckConstraint("time_slot IN ('morning', 'evening')", name="ck_observations_slot"),
    CheckConstraint("usable_width_cm >= 0", name="ck_observations_width"),
    CheckConstraint(
        "publication_status IN ('pending', 'published')", name="ck_observations_status"
    ),
    Index(
        "ix_observations_published_point_capture",
        "survey_point_id",
        "captured_at",
        postgresql_where=text("publication_status = 'published'"),
    ),
)

observation_reviews = Table(
    "observation_reviews",
    metadata,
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

vending_cases = Table(
    "vending_cases",
    metadata,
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
        "stall_width_cm > 0 AND stall_depth_cm > 0", name="ck_vending_cases_dimensions"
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

case_observations = Table(
    "case_observations",
    metadata,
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


vending_spots = Table(
    "vending_spots",
    metadata,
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

spot_requests = Table(
    "spot_requests",
    metadata,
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
    Column(
        "decision_id",
        Integer,
        ForeignKey(
            "spot_decisions.id", name="fk_spot_requests_decision", use_alter=True
        ),
    ),
    CheckConstraint("vendor_consent", name="ck_spot_requests_consent"),
    CheckConstraint(
        "stall_width_cm > 0 AND stall_depth_cm > 0", name="ck_spot_requests_dimensions"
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

spot_decisions = Table(
    "spot_decisions",
    metadata,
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
    Index("ix_spot_decisions_spot_code", "spot_code"),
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


street_segments = Table(
    "street_segments",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("corridor_id", Uuid, ForeignKey("corridors.id"), nullable=False),
    Column("sequence", Integer, nullable=False),
    Column("name", Text, nullable=False),
    Column("geometry_coordinates", JSONB, nullable=False),
    Column("length_m", Double, nullable=False),
    UniqueConstraint("corridor_id", "sequence", name="uq_segment_sequence"),
    CheckConstraint("length_m > 0 AND sequence > 0", name="ck_segment_length"),
    CheckConstraint(
        """geometry_coordinates @? 'strict $ ? (@.type() == "array" && @.size() >= 2)'
AND NOT (geometry_coordinates @? 'strict $[*] ? (@.type() != "array" || @.size() != 2)')
AND NOT (geometry_coordinates @? 'strict $[*][*] ? (@.type() != "number")')
AND NOT (geometry_coordinates @? 'strict $[*] ? (@[0] < -180 || @[0] > 180 || @[1] < -90 || @[1] > 90)')""",
        name="ck_segment_line",
    ),
)
segment_points = Table(
    "segment_points",
    metadata,
    Column(
        "segment_id",
        Uuid,
        ForeignKey("street_segments.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column(
        "survey_point_id", Integer, ForeignKey("survey_points.id"), primary_key=True
    ),
)
vending_spots.append_column(
    Column("public_display", Boolean, nullable=False, server_default=false())
)
vending_spots.append_column(
    Column("segment_id", Uuid, ForeignKey("street_segments.id"))
)
