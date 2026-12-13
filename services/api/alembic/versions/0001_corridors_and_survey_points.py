"""Create corridors and survey points."""

from alembic import op
from sqlalchemy import (
    CheckConstraint,
    Column,
    Double,
    ForeignKey,
    Integer,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "corridors",
        Column("id", Uuid, primary_key=True),
        Column("name", Text, nullable=False),
        Column("road_side", Text, nullable=False),
        Column("geometry_coordinates", JSONB, nullable=False),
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
    op.create_table(
        "survey_points",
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
        CheckConstraint(
            "latitude BETWEEN -90 AND 90", name="ck_survey_points_latitude"
        ),
        CheckConstraint(
            "longitude BETWEEN -180 AND 180", name="ck_survey_points_longitude"
        ),
    )


def downgrade() -> None:
    op.drop_table("survey_points")
    op.drop_table("corridors")
