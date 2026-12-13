"""Public, published-only clearance evidence. No legal eligibility inference."""

import os
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.db import get_engine
from app.models import (
    observations,
    segment_points,
    street_segments,
    survey_points,
    vending_spots,
)
from app.public import IST, PublicObservation, require_corridor

router = APIRouter(prefix="/api/v1/walkability")
REFERENCE_WIDTH = int(os.getenv("WALKABILITY_REFERENCE_WIDTH_CM", "150"))
THRESHOLDS = [
    int(x) for x in os.getenv("WALKABILITY_THRESHOLDS", "80,60,40").split(",")
]
if (
    REFERENCE_WIDTH <= 0
    or len(THRESHOLDS) != 3
    or not 100 >= THRESHOLDS[0] > THRESHOLDS[1] > THRESHOLDS[2] > 1
):
    raise ValueError("Invalid pilot scoring configuration")
COLORS = {
    "green": "#16835e",
    "yellow": "#d9ae18",
    "orange": "#e57828",
    "red": "#d23d49",
    "purple": "#8143a6",
    "grey": "#7c8794",
}


def score_width(width):
    if width is None:
        return {"score": None, "band": "grey", "color": COLORS["grey"]}
    if width < 0:
        raise ValueError("Width cannot be negative")
    score = min(
        100,
        int(
            (Decimal(width) * 100 / REFERENCE_WIDTH).quantize(
                Decimal(1), rounding=ROUND_HALF_UP
            )
        ),
    )
    band = "purple" if score == 0 else "red"
    for threshold, candidate in zip(THRESHOLDS, ["green", "yellow", "orange"]):
        if score >= threshold:
            band = candidate
            break
    return {"score": score, "band": band, "color": COLORS[band]}


def public_reading(row):
    if row is None:
        return {"state": "absent", **score_width(None), "observation": None}
    return {
        "state": "not_measured" if row["usable_width_cm"] is None else "measured",
        **score_width(row["usable_width_cm"]),
        "observation": PublicObservation.model_validate(row).model_dump(mode="json"),
    }


@router.get("/{corridor_id}")
def walkability(corridor_id: UUID, survey_date: date):
    start = datetime.combine(survey_date, time.min, IST)
    try:
        end = start + timedelta(days=1)
    except OverflowError:
        raise HTTPException(status_code=422, detail="Invalid survey date") from None
    with get_engine().connect() as conn:
        corridor = dict(require_corridor(conn, corridor_id))
        segments = (
            conn.execute(
                select(street_segments)
                .where(street_segments.c.corridor_id == corridor_id)
                .order_by(street_segments.c.sequence)
            )
            .mappings()
            .all()
        )
        links = (
            conn.execute(
                select(segment_points.c.segment_id, survey_points)
                .join(survey_points)
                .join(street_segments)
                .where(street_segments.c.corridor_id == corridor_id)
            )
            .mappings()
            .all()
        )
        # Public projection explicitly excludes original photo keys and private notes.
        fields = [
            getattr(observations.c, key) for key in PublicObservation.model_fields
        ]
        readings = (
            conn.execute(
                select(*fields)
                .join(survey_points)
                .where(
                    survey_points.c.corridor_id == corridor_id,
                    observations.c.publication_status == "published",
                    observations.c.captured_at < end,
                )
                .order_by(observations.c.captured_at.desc(), observations.c.id.desc())
            )
            .mappings()
            .all()
        )
        result = []
        for segment in segments:
            points = [dict(p) for p in links if p["segment_id"] == segment["id"]]
            ids = {p["id"] for p in points}
            history = [r for r in readings if r["survey_point_id"] in ids]
            today = [r for r in history if r["captured_at"] >= start]
            slots = {
                slot: public_reading(
                    next((r for r in today if r["time_slot"] == slot), None)
                )
                for slot in ("morning", "evening")
            }
            result.append(
                {
                    **dict(segment),
                    "start": segment["geometry_coordinates"][0],
                    "end": segment["geometry_coordinates"][-1],
                    "points": points,
                    "last_observation_at": history[0]["captured_at"]
                    if history
                    else None,
                    "slots": slots,
                    "history": [
                        PublicObservation.model_validate(r).model_dump(mode="json")
                        for r in history[:12]
                    ],
                }
            )
        safe_spot_fields = [
            "code",
            "landmark",
            "latitude",
            "longitude",
            "footprint_width_cm",
            "footprint_depth_cm",
            "permitted_start",
            "permitted_end",
            "availability",
            "is_demo",
            "segment_id",
        ]
        spots = (
            conn.execute(
                select(*[getattr(vending_spots.c, k) for k in safe_spot_fields])
                .join(street_segments)
                .where(
                    street_segments.c.corridor_id == corridor_id,
                    vending_spots.c.public_display.is_(True),
                )
            )
            .mappings()
            .all()
        )
    return {
        "corridor": corridor,
        "survey_date": survey_date,
        "formula": {
            "version": "clearance-v1-half-up",
            "reference_width_cm": REFERENCE_WIDTH,
            "thresholds": THRESHOLDS,
            "expression": "min(100, round(width_cm / reference_width_cm * 100))",
            "aggregation": "Latest published point reading per segment and slot; not a continuous segment survey",
        },
        "segments": result,
        "spots": [dict(s) for s in spots],
    }
