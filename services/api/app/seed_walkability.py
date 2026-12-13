"""Opt-in Phase 5 synthetic evidence, dated 2026-06-02. Never edits old rows."""

import math
from datetime import date, datetime
from itertools import pairwise
from uuid import uuid5

from sqlalchemy import and_, select
from sqlalchemy.dialects.postgresql import insert

from app.db import get_engine
from app.models import (
    corridors,
    observations,
    segment_points,
    street_segments,
    survey_points,
    vending_spots,
)
from app.public import IST
from app.seed import DEMO_ID, DEMO_NAME
from app.seed import main as seed_points

DEMO_DATE = date(2026, 6, 2)


def main():
    seed_points()
    with get_engine().begin() as conn:
        corridor = (
            conn.execute(select(corridors).where(corridors.c.id == DEMO_ID))
            .mappings()
            .one()
        )
        if not corridor["is_demo"] or corridor["name"] != DEMO_NAME:
            raise ValueError("Reserved demo corridor differs; refusing to seed")
        points = (
            conn.execute(
                select(survey_points)
                .where(survey_points.c.corridor_id == DEMO_ID)
                .order_by(survey_points.c.sequence)
            )
            .mappings()
            .all()
        )
        if len(points) != 10 or any(
            abs(p["longitude"] - (80.32 + i * 0.0001)) > 0.000001
            or abs(p["latitude"] - 26.45) > 0.000001
            for i, p in enumerate(points)
        ):
            raise ValueError(
                "Demo coordinates differ; refusing to alter survey geometry"
            )
        # Preserve original 10 fixed points (roughly 10 m spacing). Extend the
        # corridor envelope symmetrically to 100 m, then use point midpoints.
        metres_per_degree = math.pi / 180 * 6371008.8 * math.cos(math.radians(26.45))
        centre = (points[0]["longitude"] + points[-1]["longitude"]) / 2
        boundaries = (
            [centre - 50 / metres_per_degree]
            + [(a["longitude"] + b["longitude"]) / 2 for a, b in pairwise(points)]
            + [centre + 50 / metres_per_degree]
        )
        widths = [0, None, 30, 65, 100, 130, 160, 45, 115, 150]
        for i, point in enumerate(points):
            segment_id = uuid5(DEMO_ID, f"segment-{i + 1}")
            conn.execute(
                insert(street_segments)
                .values(
                    id=segment_id,
                    corridor_id=DEMO_ID,
                    sequence=i + 1,
                    name=f"Demo marker {i + 1:02} · North footpath",
                    geometry_coordinates=[
                        [boundaries[i], 26.45],
                        [boundaries[i + 1], 26.45],
                    ],
                    length_m=(boundaries[i + 1] - boundaries[i]) * metres_per_degree,
                )
                .on_conflict_do_nothing()
            )
            conn.execute(
                insert(segment_points)
                .values(segment_id=segment_id, survey_point_id=point["id"])
                .on_conflict_do_nothing()
            )
            for slot, hour in [("morning", 8), ("evening", 17)]:
                if i == 9:
                    continue  # Entirely unsurveyed on this demo date.
                width = (
                    widths[i]
                    if slot == "morning"
                    else [40, 90, 0, 120, 60, 150, 100, None, 135][i]
                )
                category = (
                    "Cause unclear"
                    if width is None
                    else "No obstruction"
                    if width >= 120
                    else ["Temporary barrier", "Parked vehicle", "Fixed obstruction"][
                        i % 3
                    ]
                )
                conn.execute(
                    insert(observations)
                    .values(
                        id=uuid5(
                            DEMO_ID, f"phase5:{DEMO_DATE}:{point['point_code']}:{slot}"
                        ),
                        survey_point_id=point["id"],
                        captured_at=datetime(2026, 6, 2, hour, i, tzinfo=IST),
                        time_slot=slot,
                        usable_width_cm=width,
                        blockage_label=category,
                        publication_status="published",
                        is_demo=True,
                    )
                    .on_conflict_do_nothing()
                )
        for i, label in [(3, "A"), (7, "B")]:
            values = {
                "code": f"DEMO-WALK-{label}",
                "landmark": f"Demo candidate {label} · North footpath",
                "locality": "Synthetic Kanpur pilot",
                "latitude": 26.45003,
                "longitude": points[i]["longitude"],
                "footprint_width_cm": 150 + i * 10,
                "footprint_depth_cm": 120,
                "permitted_start": 540,
                "permitted_end": 1080,
                "availability": "unverified",
                "authority_source": "Synthetic example. No authority record or approval.",
                "is_demo": True,
            }
            # Reconnect only an unchanged synthetic fixture after a schema cycle.
            # Never overwrite real inventory or reviewer-edited candidate fields.
            conn.execute(
                insert(vending_spots)
                .values(
                    **values,
                    public_display=True,
                    segment_id=uuid5(DEMO_ID, f"segment-{i + 1}"),
                )
                .on_conflict_do_update(
                    index_elements=[vending_spots.c.code],
                    set_={
                        "public_display": True,
                        "segment_id": uuid5(DEMO_ID, f"segment-{i + 1}"),
                    },
                    where=and_(
                        *(
                            getattr(vending_spots.c, key) == value
                            for key, value in values.items()
                        ),
                        vending_spots.c.confirmed_on.is_(None),
                    ),
                )
            )
    print(
        "Phase 5 synthetic seed complete: 10 segments, 18 readings on 2026-06-02, 2 demo candidates. No municipal availability asserted."
    )


if __name__ == "__main__":
    main()
