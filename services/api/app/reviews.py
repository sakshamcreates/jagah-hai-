from datetime import datetime, timezone
from io import BytesIO
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from PIL import Image, ImageOps
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import Connection, RowMapping

from app.auth import REVIEWER_API, ActiveReviewer, ReviewerWrite
from app.db import get_engine
from app.models import corridors, observation_reviews, observations, survey_points
from app.private_photos import photo_content_type, photo_path, save_photo
from app.submissions import read_photo_form

router = APIRouter(prefix=REVIEWER_API)
public_photos = APIRouter()
PUBLIC_PHOTOS = "/api/v1/public-photos"
Category = Literal[
    "vending_stall",
    "parked_vehicle",
    "fixed_obstruction",
    "temporary_obstruction",
    "no_obstruction",
    "cause_unclear",
]
CATEGORY_LABELS = {
    "vending_stall": "Vending stall",
    "parked_vehicle": "Parked vehicle",
    "fixed_obstruction": "Fixed obstruction",
    "temporary_obstruction": "Temporary obstruction",
    "no_obstruction": "No obstruction observed",
    "cause_unclear": "Cause unclear",
}


class Verification(BaseModel):
    category: Category
    note: str = Field(max_length=2000)


class Publication(BaseModel):
    include_photo: bool = Field(strict=True)


class ReviewReading(BaseModel):
    id: UUID
    corridor_name: str
    road_side: str
    point_code: str
    landmark: str
    captured_at: datetime
    time_slot: str
    usable_width_cm: int | None
    is_demo: bool
    publication_status: str
    category: Category | None
    note: str | None
    verified_at: datetime | None
    redacted_at: datetime | None
    has_original: bool


def readings_query():
    o, r, p, c = observations.c, observation_reviews.c, survey_points.c, corridors.c
    return select(
        o.id,
        c.name.label("corridor_name"),
        c.road_side,
        p.point_code,
        p.landmark,
        o.captured_at,
        o.time_slot,
        o.usable_width_cm,
        o.is_demo,
        o.publication_status,
        r.category,
        r.note,
        r.verified_at,
        r.redacted_at,
        o.private_photo_key.is_not(None).label("has_original"),
    ).select_from(
        observations.join(survey_points, p.id == o.survey_point_id)
        .join(corridors, c.id == p.corridor_id)
        .outerjoin(observation_reviews, r.observation_id == o.id)
    )


def lock_observation(connection: Connection, observation_id: UUID) -> RowMapping:
    row = (
        connection.execute(
            select(observations)
            .where(observations.c.id == observation_id)
            .with_for_update()
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Observation not found")
    return row


def reading(connection: Connection, observation_id: UUID) -> ReviewReading:
    return ReviewReading.model_validate(
        connection.execute(readings_query().where(observations.c.id == observation_id))
        .mappings()
        .one()
    )


def image_response(key: UUID | None, media_type: str | None) -> FileResponse:
    if key is None or not photo_path(key).is_file():
        raise HTTPException(status_code=404, detail="Photo not found")
    return FileResponse(
        photo_path(key),
        media_type=media_type,
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"},
    )


@router.get("/observations")
def list_readings(session: ActiveReviewer) -> list[ReviewReading]:
    with get_engine().connect() as connection:
        rows = connection.execute(
            readings_query().order_by(
                observations.c.captured_at.desc(), observations.c.id
            )
        ).mappings()
        return [ReviewReading.model_validate(row) for row in rows]


@router.put("/observations/{observation_id}/verification")
def verify(
    observation_id: UUID, data: Verification, session: ReviewerWrite
) -> ReviewReading:
    with get_engine().begin() as connection:
        lock_observation(connection, observation_id)
        values = {
            "category": data.category,
            "note": data.note.strip(),
            "verified_by": session.account_id,
            "verified_at": datetime.now(timezone.utc),
        }
        connection.execute(
            insert(observation_reviews)
            .values(observation_id=observation_id, **values)
            .on_conflict_do_update(
                index_elements=[observation_reviews.c.observation_id], set_=values
            )
        )
        return reading(connection, observation_id)


def store_redaction(
    observation_id: UUID, reviewer_id: UUID, photo: bytes
) -> ReviewReading:
    try:
        photo_content_type(photo)
        with Image.open(BytesIO(photo), formats=("JPEG", "PNG", "WEBP")) as source:
            sanitized = ImageOps.exif_transpose(source).convert("RGB")
        sanitized.info.clear()
        encoded = BytesIO()
        sanitized.save(encoded, format="JPEG", quality=90)
    except (ValueError, OSError) as error:
        raise HTTPException(
            status_code=422, detail="Choose a valid, still JPEG, PNG or WebP image"
        ) from error

    r = observation_reviews.c
    with get_engine().begin() as connection:
        observation = lock_observation(connection, observation_id)
        if (
            connection.scalar(
                select(r.observation_id).where(r.observation_id == observation_id)
            )
            is None
        ):
            raise HTTPException(
                status_code=409,
                detail="Verify the observation before attaching a redacted photo",
            )
        original_key = observation["private_photo_key"]
        key = uuid4()
        try:
            if original_key:
                original = photo_path(original_key)
                if original.is_file() and original.read_bytes() == photo:
                    raise HTTPException(
                        status_code=422,
                        detail="Attach a separate redacted photo, not the original upload",
                    )
            save_photo(photo_path(key), encoded.getvalue())
        except OSError:
            raise HTTPException(
                status_code=503, detail="Could not store the redacted photo. Try again."
            ) from None
        connection.execute(
            update(observation_reviews)
            .where(r.observation_id == observation_id)
            .values(
                redacted_photo_key=key,
                redacted_by=reviewer_id,
                redacted_at=datetime.now(timezone.utc),
            )
        )
        return reading(connection, observation_id)


@router.put("/observations/{observation_id}/redacted-photo")
async def upload_redaction(
    observation_id: UUID, request: Request, session: ReviewerWrite
) -> ReviewReading:
    fields, photo = await read_photo_form(request, {"checked", "photo"})
    if fields.get("checked") != "true":
        raise HTTPException(
            status_code=422,
            detail="Confirm you checked the redacted photo before attaching it",
        )
    return await run_in_threadpool(
        store_redaction, observation_id, session.account_id, photo
    )


@router.post("/observations/{observation_id}/publish")
def publish(
    observation_id: UUID, data: Publication, session: ReviewerWrite
) -> ReviewReading:
    r = observation_reviews.c
    with get_engine().begin() as connection:
        lock_observation(connection, observation_id)
        review = connection.execute(
            select(r.category, r.redacted_photo_key).where(
                r.observation_id == observation_id
            )
        ).one_or_none()
        if review is None:
            raise HTTPException(
                status_code=409, detail="Verify the observation before publishing"
            )
        url = None
        if data.include_photo:
            if (
                review.redacted_photo_key is None
                or not photo_path(review.redacted_photo_key).is_file()
            ):
                raise HTTPException(
                    status_code=409,
                    detail="Attach a checked redacted photo before publishing with a photo",
                )
            url = f"{PUBLIC_PHOTOS}/{review.redacted_photo_key}"
        connection.execute(
            update(observations)
            .where(observations.c.id == observation_id)
            .values(
                publication_status="published",
                public_photo_url=url,
                blockage_label=CATEGORY_LABELS[review.category],
            )
        )
        return reading(connection, observation_id)


@router.get("/observations/{observation_id}/original")
def original_image(observation_id: UUID, session: ActiveReviewer) -> FileResponse:
    o = observations.c
    with get_engine().connect() as connection:
        row = connection.execute(
            select(o.private_photo_key, o.private_photo_content_type).where(
                o.id == observation_id
            )
        ).one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Photo not found")
    return image_response(row.private_photo_key, row.private_photo_content_type)


@router.get("/observations/{observation_id}/redacted")
def redacted_image(observation_id: UUID, session: ActiveReviewer) -> FileResponse:
    r = observation_reviews.c
    with get_engine().connect() as connection:
        key = connection.scalar(
            select(r.redacted_photo_key).where(r.observation_id == observation_id)
        )
    return image_response(key, "image/jpeg")


@public_photos.get(f"{PUBLIC_PHOTOS}/{{key}}")
def public_image(key: UUID) -> FileResponse:
    o = observations.c
    with get_engine().connect() as connection:
        found = connection.scalar(
            select(o.id)
            .where(
                o.publication_status == "published",
                o.public_photo_url == f"{PUBLIC_PHOTOS}/{key}",
            )
            .limit(1)
        )
    return image_response(key if found else None, "image/jpeg")
