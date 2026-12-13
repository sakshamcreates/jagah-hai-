import hashlib
import json
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID, uuid4, uuid5

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel
from python_multipart.exceptions import MultipartParseError
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from starlette.datastructures import FormData, UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser
from starlette.requests import ClientDisconnect

from app.auth import PRIVATE_API, ActiveSurveyor, SurveyorWrite
from app.db import get_engine
from app.models import corridors, observations, survey_points
from app.private_photos import (
    EXTENSIONS,
    MAX_PHOTO_BYTES,
    photo_content_type,
    photo_path,
    save_photo,
)
from app.public import CorridorPoints, list_points

router = APIRouter(prefix=PRIVATE_API)
MAX_BODY_BYTES = MAX_PHOTO_BYTES + 64 * 1024
FIELDS = {
    "survey_point_id",
    "captured_at",
    "time_slot",
    "measurement",
    "usable_width_cm",
    "submission_id",
    "photo",
}


class UploadTooLarge(MultiPartException):
    pass


class SubmissionMultipart(MultiPartParser):
    complete = False

    def on_end(self) -> None:
        self.complete = True


class SubmissionReceipt(BaseModel):
    observation_id: UUID
    status: Literal["pending"] = "pending"


@dataclass(frozen=True)
class Submission:
    survey_point_id: int
    captured_at: datetime
    time_slot: str
    usable_width_cm: int | None
    submission_id: UUID
    photo: bytes

    def digest(self) -> str:
        digest = hashlib.sha256(
            json.dumps(
                [
                    self.survey_point_id,
                    self.captured_at.isoformat(),
                    self.time_slot,
                    self.usable_width_cm,
                ]
            ).encode("ascii")
        )
        digest.update(self.photo)
        return digest.hexdigest()


def field_error(field: str, message: str, status: int = 422) -> HTTPException:
    return HTTPException(
        status_code=status, detail={"field": field, "message": message}
    )


async def bounded_body(request: Request) -> AsyncIterator[bytes]:
    size = 0
    try:
        async for chunk in request.stream():
            size += len(chunk)
            if size > MAX_BODY_BYTES:
                raise UploadTooLarge("Photo must be 10 MiB or smaller")
            yield chunk
    except ClientDisconnect:
        raise MultiPartException("Upload interrupted") from None


def parse_fields(form: FormData, content: bytes) -> Submission:
    def value(name: str) -> str:
        item = form.get(name)
        return item if isinstance(item, str) else ""

    point = value("survey_point_id")
    if not re.fullmatch(r"[0-9]{1,10}", point) or not 0 < int(point) <= 2_147_483_647:
        raise field_error("survey_point_id", "Choose a fixed survey point")

    timestamp = value("captured_at")
    try:
        if not re.fullmatch(
            r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}"
            r"(?::[0-9]{2}(?:\.[0-9]{1,6})?)?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])",
            timestamp,
        ):
            raise ValueError
        captured_at = datetime.fromisoformat(
            timestamp.replace("Z", "+00:00")
        ).astimezone(timezone.utc)
    except (ValueError, OverflowError):
        raise field_error(
            "captured_at", "Enter a valid date and time with a UTC offset"
        ) from None

    slot = value("time_slot")
    if slot not in ("morning", "evening"):
        raise field_error("time_slot", "Choose Morning or Evening")

    measurement = value("measurement")
    raw_width = value("usable_width_cm")
    if measurement == "not_measured" and not raw_width:
        width = None
    elif (
        measurement == "measured"
        and re.fullmatch(r"[0-9]{1,10}", raw_width)
        and int(raw_width) <= 2_147_483_647
    ):
        width = int(raw_width)
    else:
        raise field_error(
            "usable_width_cm",
            "Enter a whole number of centimetres or choose Not measured",
        )

    try:
        submission_id = UUID(value("submission_id"))
    except ValueError:
        raise field_error("submission_id", "Submission ID must be a UUID") from None
    return Submission(int(point), captured_at, slot, width, submission_id, content)


async def read_photo_form(request: Request, fields: set[str]) -> tuple[FormData, bytes]:
    content_type = request.headers.get("content-type", "")
    if content_type.split(";", 1)[0].strip().lower() != "multipart/form-data":
        raise HTTPException(status_code=415, detail="Use multipart form data")
    content_length = request.headers.get("content-length", "")
    if content_length.isdecimal() and int(content_length) > MAX_BODY_BYTES:
        raise field_error("photo", "Photo must be 10 MiB or smaller", 413)

    parser = SubmissionMultipart(
        request.headers,
        bounded_body(request),
        max_files=1,
        max_fields=len(fields - {"photo"}),
        max_part_size=1024,
    )
    try:
        form = await parser.parse()
    except UploadTooLarge as error:
        raise field_error("photo", str(error), 413) from None
    except (MultiPartException, MultipartParseError):
        raise HTTPException(
            status_code=400, detail="Could not read the submission form"
        ) from None

    try:
        if not parser.complete:
            raise HTTPException(status_code=400, detail="Upload interrupted")
        keys = [key for key, _ in form.multi_items()]
        if any(key not in fields for key in keys) or len(set(keys)) != len(keys):
            raise HTTPException(
                status_code=422, detail="Unexpected or repeated submission fields"
            )
        photo = form.get("photo")
        if not isinstance(photo, UploadFile):
            raise field_error("photo", "Take or choose a photo")
        content = await photo.read(MAX_PHOTO_BYTES + 1)
        if len(content) > MAX_PHOTO_BYTES:
            raise field_error("photo", "Photo must be 10 MiB or smaller", 413)
        return FormData(
            (key, value) for key, value in form.multi_items() if key != "photo"
        ), content
    finally:
        await form.close()


async def read_submission(request: Request) -> Submission:
    fields, content = await read_photo_form(request, FIELDS)
    return parse_fields(fields, content)


def persist_submission(account_id: UUID, submission: Submission) -> UUID:
    digest = submission.digest()
    key = uuid5(account_id, submission.submission_id.hex)
    rows = observations.c
    with get_engine().begin() as connection:
        point = connection.execute(
            select(survey_points.c.id, corridors.c.is_demo)
            .join(corridors, corridors.c.id == survey_points.c.corridor_id)
            .where(survey_points.c.id == submission.survey_point_id)
        ).one_or_none()
        if point is None:
            raise field_error(
                "survey_point_id", "Choose an existing fixed survey point"
            )

        try:
            content_type = photo_content_type(submission.photo)
        except ValueError as error:
            raise field_error("photo", str(error)) from None

        inserted = connection.scalar(
            insert(observations)
            .values(
                id=uuid4(),
                survey_point_id=point.id,
                captured_at=submission.captured_at,
                time_slot=submission.time_slot,
                usable_width_cm=submission.usable_width_cm,
                publication_status="pending",
                is_demo=point.is_demo,
                public_photo_url=None,
                surveyor_id=account_id,
                submission_id=submission.submission_id,
                submission_digest=digest,
                private_photo_key=key,
                private_photo_content_type=content_type,
            )
            .on_conflict_do_nothing(constraint="uq_observations_surveyor_submission")
            .returning(rows.id)
        )

        if inserted is None:
            existing = connection.execute(
                select(rows.id, rows.submission_digest, rows.private_photo_key).where(
                    rows.surveyor_id == account_id,
                    rows.submission_id == submission.submission_id,
                )
            ).one()
            if existing.submission_digest != digest:
                raise HTTPException(
                    status_code=409,
                    detail="This submission ID already has different content",
                )
            result = existing.id
            key = existing.private_photo_key
        else:
            result = inserted

        try:
            path = photo_path(key)
            if inserted is not None or not path.is_file():
                # The transaction commits only after the original is atomically on disk.
                # A retry uses the same storage key if a write outlives a rolled-back insert.
                save_photo(path, submission.photo)
        except OSError:
            raise HTTPException(
                status_code=503,
                detail="Could not store the photo. Retry the submission.",
            ) from None
    return result


@router.get("/points")
def fixed_points(corridor_id: UUID, session: ActiveSurveyor) -> CorridorPoints:
    return list_points(corridor_id)


@router.post("/observations")
async def submit(request: Request, session: SurveyorWrite) -> SubmissionReceipt:
    submission = await read_submission(request)
    observation_id = await run_in_threadpool(
        persist_submission, session.account_id, submission
    )
    return SubmissionReceipt(observation_id=observation_id)


@router.get("/observations/{observation_id}/photo")
def original_photo(observation_id: UUID, session: ActiveSurveyor) -> FileResponse:
    rows = observations.c
    with get_engine().connect() as connection:
        original = connection.execute(
            select(rows.private_photo_key, rows.private_photo_content_type).where(
                rows.id == observation_id, rows.surveyor_id == session.account_id
            )
        ).one_or_none()

    if original is None or not original.private_photo_key:
        raise HTTPException(status_code=404, detail="Original photo not found")
    path = photo_path(original.private_photo_key)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Original photo not found")
    content_type = original.private_photo_content_type
    return FileResponse(
        path,
        media_type=content_type,
        filename=f"original.{EXTENSIONS[content_type]}",
        headers={"X-Content-Type-Options": "nosniff"},
    )
