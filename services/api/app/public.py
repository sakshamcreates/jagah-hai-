from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.engine import Connection, RowMapping

from app.db import get_engine
from app.models import corridors, observations, survey_points

router = APIRouter(prefix="/api/v1/corridors")
IST = ZoneInfo("Asia/Kolkata")


class Corridor(BaseModel):
    id: UUID
    name: str
    road_side: str
    is_demo: bool
    geometry_coordinates: list[tuple[float, float]]


class Point(BaseModel):
    id: int
    point_code: str
    sequence: int
    latitude: float
    longitude: float
    landmark: str


class CorridorPoints(BaseModel):
    corridor: Corridor
    points: list[Point]


class PublicObservation(BaseModel):
    survey_point_id: int
    captured_at: datetime
    time_slot: Literal["morning", "evening"]
    usable_width_cm: int | None
    public_photo_url: str | None
    blockage_label: str | None
    is_demo: bool


class CorridorObservations(BaseModel):
    survey_date: date
    observations: list[PublicObservation]


def require_corridor(connection: Connection, corridor_id: UUID) -> RowMapping:
    row = (
        connection.execute(select(corridors).where(corridors.c.id == corridor_id))
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Corridor not found")
    return row


@router.get("/{corridor_id}/points")
def list_points(corridor_id: UUID) -> CorridorPoints:
    with get_engine().connect() as connection:
        corridor = require_corridor(connection, corridor_id)
        points = (
            connection.execute(
                select(survey_points)
                .where(survey_points.c.corridor_id == corridor_id)
                .order_by(survey_points.c.sequence)
            )
            .mappings()
            .all()
        )

    return CorridorPoints(
        corridor=Corridor.model_validate(corridor),
        points=[Point.model_validate(point) for point in points],
    )


@router.get("/{corridor_id}/observations")
def list_observations(
    corridor_id: UUID,
    survey_date: Annotated[
        str,
        Query(
            pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$", description="Survey date in IST"
        ),
    ],
) -> CorridorObservations:
    try:
        local_date = date.fromisoformat(survey_date)
        start = datetime.combine(local_date, time.min, IST).astimezone(timezone.utc)
        end = datetime.combine(
            local_date + timedelta(days=1), time.min, IST
        ).astimezone(timezone.utc)
    except (ValueError, OverflowError):
        raise HTTPException(status_code=422, detail="Invalid survey date") from None

    reading = observations.c
    with get_engine().connect() as connection:
        require_corridor(connection, corridor_id)
        published = (
            connection.execute(
                select(
                    reading.survey_point_id,
                    reading.captured_at,
                    reading.time_slot,
                    reading.usable_width_cm,
                    reading.public_photo_url,
                    reading.blockage_label,
                    reading.is_demo,
                )
                .join(survey_points, survey_points.c.id == reading.survey_point_id)
                .where(
                    survey_points.c.corridor_id == corridor_id,
                    reading.publication_status == "published",
                    reading.captured_at >= start,
                    reading.captured_at < end,
                )
                .distinct(reading.survey_point_id, reading.time_slot)
                .order_by(
                    reading.survey_point_id,
                    reading.time_slot,
                    reading.captured_at.desc(),
                    reading.id.desc(),
                )
            )
            .mappings()
            .all()
        )

    return CorridorObservations(
        survey_date=local_date,
        observations=[PublicObservation.model_validate(row) for row in published],
    )
