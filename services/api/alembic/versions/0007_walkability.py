"""Explicit walking segments and opt-in public inventory display.

PostGIS spatial view is created only when the extension is already installed.
No extension installation or changes to existing survey records.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "street_segments",
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column(
            "corridor_id", sa.Uuid, sa.ForeignKey("corridors.id"), nullable=False
        ),
        sa.Column("sequence", sa.Integer, nullable=False),
        sa.Column("name", sa.Text, nullable=False),
        sa.Column("geometry_coordinates", JSONB, nullable=False),
        sa.Column("length_m", sa.Double, nullable=False),
        sa.UniqueConstraint("corridor_id", "sequence", name="uq_segment_sequence"),
        sa.CheckConstraint("length_m > 0 AND sequence > 0", name="ck_segment_length"),
        sa.CheckConstraint(
            """geometry_coordinates @? 'strict $ ? (@.type() == "array" && @.size() >= 2)'
AND NOT (geometry_coordinates @? 'strict $[*] ? (@.type() != "array" || @.size() != 2)')
AND NOT (geometry_coordinates @? 'strict $[*][*] ? (@.type() != "number")')
AND NOT (geometry_coordinates @? 'strict $[*] ? (@[0] < -180 || @[0] > 180 || @[1] < -90 || @[1] > 90)')""",
            name="ck_segment_line",
        ),
    )
    op.create_table(
        "segment_points",
        sa.Column(
            "segment_id",
            sa.Uuid,
            sa.ForeignKey("street_segments.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "survey_point_id",
            sa.Integer,
            sa.ForeignKey("survey_points.id"),
            primary_key=True,
        ),
    )
    op.add_column(
        "vending_spots",
        sa.Column(
            "public_display", sa.Boolean, nullable=False, server_default=sa.false()
        ),
    )
    op.add_column(
        "vending_spots",
        sa.Column("segment_id", sa.Uuid, sa.ForeignKey("street_segments.id")),
    )
    if op.get_bind().scalar(
        sa.text("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname='postgis')")
    ):
        op.execute("""CREATE VIEW street_segments_spatial AS SELECT id,
          ST_SetSRID(ST_GeomFromGeoJSON(json_build_object('type','LineString',
          'coordinates',geometry_coordinates)::text),4326) AS geom FROM street_segments""")


def downgrade():
    op.execute("DROP VIEW IF EXISTS street_segments_spatial")
    op.drop_column("vending_spots", "segment_id")
    op.drop_column("vending_spots", "public_display")
    op.drop_table("segment_points")
    op.drop_table("street_segments")
