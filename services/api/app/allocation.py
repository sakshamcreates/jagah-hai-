from datetime import date
from html import escape
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field, StringConstraints, model_validator
from sqlalchemy import insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.engine import Connection, RowMapping

from app.auth import REVIEWER_API, ActiveReviewer, ReviewerWrite
from app.cases import (
    Assessment,
    CaseDetail,
    CaseInput,
    Link,
    case_row,
    detail,
    printable_response,
    report_text,
    save_links,
    validate_links,
)
from app.db import get_engine
from app.models import spot_decisions, spot_requests, vending_cases, vending_spots

router = APIRouter(prefix=REVIEWER_API + "/allocations")

Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)
]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1500)]
Dimension = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]
Code = Annotated[str, StringConstraints(pattern=r"^[A-Z0-9][A-Z0-9-]{0,23}$")]
Clock = Annotated[str, StringConstraints(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]
Availability = Literal["confirmed", "unverified", "unavailable"]
Outcome = Literal["allotted", "more_evidence", "rejected", "alternative_offered"]
RequestStatus = Literal[
    "requested",
    "recommended",
    "submitted",
    "allotted",
    "more_evidence",
    "rejected",
    "alternative_offered",
]


def minute(value: str) -> int:
    hour, mins = value.split(":")
    return int(hour) * 60 + int(mins)


def clock(value: int) -> str:
    return f"{value // 60:02}:{value % 60:02}"


class Hours(BaseModel):
    start: Clock
    end: Clock

    @model_validator(mode="after")
    def distinct_endpoints(self):
        if self.start == self.end:
            raise ValueError("The start and end times must differ")
        return self

    def segments(self) -> list[tuple[int, int]]:
        start, end = minute(self.start), minute(self.end)
        if start < end:
            return [(start, end)]
        return [(start, 1440)] + ([(0, end)] if end else [])

    def includes(self, other: "Hours") -> bool:
        return all(
            any(a <= start and end <= b for a, b in self.segments())
            for start, end in other.segments()
        )

    def overlaps(self, other: "Hours") -> bool:
        return any(
            a < d and c < b for a, b in self.segments() for c, d in other.segments()
        )

    def label(self) -> str:
        suffix = " (ends next day)" if self.start > self.end else ""
        return f"{self.start}–{self.end}{suffix}"


def saved_hours(row: RowMapping, prefix: str) -> Hours:
    return Hours(start=clock(row[prefix + "_start"]), end=clock(row[prefix + "_end"]))


class SpotInput(BaseModel):
    code: Code
    landmark: Name
    locality: Name
    latitude: float = Field(ge=-90, le=90, allow_inf_nan=False)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False)
    footprint_width_cm: Dimension
    footprint_depth_cm: Dimension
    permitted_hours: Hours
    availability: Availability
    authority_source: Name
    confirmed_on: date | None = None
    is_demo: bool = Field(strict=True, default=False)

    @model_validator(mode="after")
    def confirmed_date(self):
        if self.availability == "confirmed" and self.confirmed_on is None:
            raise ValueError(
                "A confirmed spot needs the date its availability was last confirmed"
            )
        return self


class RequestInput(BaseModel):
    vendor_label: Name
    preferred_locality: Name
    current_location: Note = ""
    stall_width_cm: Dimension
    stall_depth_cm: Dimension
    requested_hours: Hours
    vendor_consent: Literal[True]
    report_consent: bool = Field(strict=True)


class RequestSummary(BaseModel):
    id: UUID
    vendor_label: str
    preferred_locality: str
    status: RequestStatus


class RequestDetail(RequestSummary, RequestInput):
    recommended_code: str | None
    evidence_case_id: UUID | None
    evidence: CaseDetail | None
    submitted_on: date | None
    submission_channel: str | None
    submission_reference: str | None
    decision: "Decision | None"


class Candidate(BaseModel):
    spot: SpotInput
    footprint_fits: bool
    hours_fit: bool
    hours_available: bool
    can_recommend: bool
    reasons: list[str]


class Recommendation(BaseModel):
    spot_code: Code
    placement: Name
    links: list[Link] = Field(max_length=100)
    assessment: Assessment = "needs_more_evidence"
    assessment_reason: Note = ""
    evidence_gaps: Note = ""


class Submission(BaseModel):
    submitted_on: date
    submission_channel: Name
    submission_reference: Note = ""


class DecisionInput(BaseModel):
    outcome: Outcome
    decision_on: date
    authority: Name
    official_reference: Note = ""
    spot_code: Code | None = None
    approved_hours: Hours | None = None
    conditions: Note = ""
    certificate_reference: Note = ""

    @model_validator(mode="after")
    def decision_requirements(self):
        if self.outcome == "allotted":
            if (
                not self.spot_code
                or not self.official_reference
                or not self.approved_hours
            ):
                raise ValueError(
                    "An allotment needs a spot, approved hours and the official decision reference"
                )
        elif self.approved_hours or self.certificate_reference:
            raise ValueError(
                "Approved hours and certificate references belong to allotments"
            )
        if self.outcome == "alternative_offered" and not self.spot_code:
            raise ValueError("Choose the spot the authority offered")
        if self.outcome in ("more_evidence", "rejected") and not self.conditions:
            raise ValueError("Record what the authority said")
        return self


class Decision(DecisionInput):
    id: int
    landmark: str | None
    locality: str | None


def get_spot(connection: Connection, code: str, lock: bool = False) -> RowMapping:
    statement = select(vending_spots).where(vending_spots.c.code == code)
    if lock:
        statement = statement.with_for_update()
    row = connection.execute(statement).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Vending spot not found")
    return row


def spot_record(row: RowMapping) -> SpotInput:
    return SpotInput(**row, permitted_hours=saved_hours(row, "permitted"))


def spot_values(data: SpotInput) -> dict:
    return {
        **data.model_dump(exclude={"permitted_hours"}),
        "permitted_start": minute(data.permitted_hours.start),
        "permitted_end": minute(data.permitted_hours.end),
    }


def get_request(
    connection: Connection, request_id: UUID, lock: bool = False
) -> RowMapping:
    statement = select(spot_requests).where(spot_requests.c.id == request_id)
    if lock:
        statement = statement.with_for_update()
    row = connection.execute(statement).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "Vending request not found")
    return row


def request_record(connection: Connection, row: RowMapping) -> RequestDetail:
    case_id = row["evidence_case_id"]
    evidence = detail(connection, case_row(connection, case_id)) if case_id else None
    decision = None
    if row["decision_id"] is not None:
        saved = (
            connection.execute(
                select(spot_decisions).where(spot_decisions.c.id == row["decision_id"])
            )
            .mappings()
            .one()
        )
        approved = (
            saved_hours(saved, "approved")
            if saved["approved_start"] is not None
            else None
        )
        decision = Decision(**saved, approved_hours=approved)
    return RequestDetail(
        **row,
        requested_hours=saved_hours(row, "requested"),
        evidence=evidence,
        decision=decision,
    )


def active_spot_allocations(connection: Connection, codes: list[str], excluding: UUID):
    d, r = spot_decisions.c, spot_requests.c
    rows = connection.execute(
        select(d.spot_code, d.approved_start, d.approved_end)
        .join(spot_requests, r.decision_id == d.id)
        .where(r.status == "allotted", d.spot_code.in_(codes), r.id != excluding)
    ).mappings()
    hours: dict[str, list[Hours]] = {}
    for row in rows:
        hours.setdefault(row["spot_code"], []).append(saved_hours(row, "approved"))
    return hours


def footprint_fits(request: RowMapping, spot: SpotInput) -> bool:
    return (
        request["stall_width_cm"] <= spot.footprint_width_cm
        and request["stall_depth_cm"] <= spot.footprint_depth_cm
    )


def evaluate(request: RowMapping, spot: SpotInput, active: list[Hours]) -> Candidate:
    required = saved_hours(request, "requested")
    fits = footprint_fits(request, spot)
    hours_fit = spot.permitted_hours.includes(required)
    conflict = any(approval.overlaps(required) for approval in active)
    reasons = [
        "Stall fits within the listed footprint"
        if fits
        else "Stall exceeds the listed footprint",
        "Requested hours fit within permitted hours"
        if hours_fit
        else "Requested hours exceed permitted hours",
    ]
    if spot.availability == "unverified":
        reasons.append("Availability unknown. Verify it with the authority.")
    elif spot.availability == "unavailable":
        reasons.append("Marked occupied or unavailable")
    else:
        reasons.append("Availability confirmed in the inventory")
    if conflict:
        reasons.append("Another recorded allotment overlaps the requested hours")
    available = spot.availability == "confirmed" and not conflict
    return Candidate(
        spot=spot,
        footprint_fits=fits,
        hours_fit=hours_fit,
        hours_available=available,
        can_recommend=fits and hours_fit and available and not spot.is_demo,
        reasons=reasons,
    )


@router.get("/spots")
def inventory(session: ActiveReviewer) -> list[SpotInput]:
    with get_engine().connect() as connection:
        rows = connection.execute(
            select(vending_spots).order_by(
                vending_spots.c.landmark, vending_spots.c.code
            )
        ).mappings()
        return [spot_record(row) for row in rows]


@router.post("/spots", status_code=201)
def add_spot(data: SpotInput, session: ReviewerWrite) -> SpotInput:
    with get_engine().begin() as connection:
        added = connection.scalar(
            pg_insert(vending_spots)
            .values(**spot_values(data))
            .on_conflict_do_nothing(index_elements=[vending_spots.c.code])
            .returning(vending_spots.c.code)
        )
        if added is None:
            raise HTTPException(409, "That spot code already exists")
    return data


@router.put("/spots/{code}")
def edit_spot(code: Code, data: SpotInput, session: ReviewerWrite) -> SpotInput:
    with get_engine().begin() as connection:
        previous = get_spot(connection, code, lock=True)
        if code != data.code or previous["is_demo"] != data.is_demo:
            raise HTTPException(422, "A spot keeps its code and demo designation")
        connection.execute(
            update(vending_spots)
            .where(vending_spots.c.code == code)
            .values(**spot_values(data))
        )
    return data


@router.get("/requests")
def list_requests(session: ActiveReviewer) -> list[RequestSummary]:
    r = spot_requests.c
    with get_engine().connect() as connection:
        rows = connection.execute(
            select(r.id, r.vendor_label, r.preferred_locality, r.status).order_by(
                r.vendor_label, r.id
            )
        ).mappings()
        return [RequestSummary.model_validate(row) for row in rows]


@router.post("/requests", status_code=201)
def create_request(data: RequestInput, session: ReviewerWrite) -> RequestDetail:
    request_id = uuid4()
    with get_engine().begin() as connection:
        connection.execute(
            insert(spot_requests).values(
                **data.model_dump(exclude={"requested_hours"}),
                id=request_id,
                created_by=session.account_id,
                requested_start=minute(data.requested_hours.start),
                requested_end=minute(data.requested_hours.end),
            )
        )
        return request_record(connection, get_request(connection, request_id))


@router.get("/requests/{request_id}")
def read_request(request_id: UUID, session: ActiveReviewer) -> RequestDetail:
    with get_engine().connect() as connection:
        return request_record(connection, get_request(connection, request_id))


@router.get("/requests/{request_id}/candidates")
def shortlist(request_id: UUID, session: ActiveReviewer) -> list[Candidate]:
    with get_engine().connect() as connection:
        request = get_request(connection, request_id)
        rows = connection.execute(
            select(vending_spots).where(vending_spots.c.is_demo.is_(False))
        ).mappings()
        locality = " ".join(request["preferred_locality"].casefold().split())
        spots = [
            spot_record(row)
            for row in rows
            if " ".join(row["locality"].casefold().split()) == locality
        ]
        active = active_spot_allocations(
            connection, [spot.code for spot in spots], request_id
        )
        result = [evaluate(request, spot, active.get(spot.code, [])) for spot in spots]
        return sorted(
            result,
            key=lambda item: (
                not item.can_recommend,
                item.spot.landmark.casefold(),
                item.spot.code,
            ),
        )


@router.post("/requests/{request_id}/recommendation")
def recommend(
    request_id: UUID, data: Recommendation, session: ReviewerWrite
) -> RequestDetail:
    with get_engine().begin() as connection:
        request = get_request(connection, request_id, lock=True)
        if request["status"] not in {
            "requested",
            "recommended",
            "more_evidence",
            "alternative_offered",
        }:
            raise HTTPException(
                409,
                "This request is awaiting an authority decision or has reached a final outcome",
            )
        spot = spot_record(get_spot(connection, data.spot_code, lock=True))
        active = active_spot_allocations(connection, [spot.code], request_id)
        if not evaluate(request, spot, active.get(spot.code, [])).can_recommend:
            raise HTTPException(
                409,
                "Recommend a confirmed spot with a suitable footprint and available hours",
            )
        packet = CaseInput(
            proposed_location=f"{spot.landmark} · {spot.code}",
            spot_type="alternative",
            stall_width_cm=request["stall_width_cm"],
            stall_depth_cm=request["stall_depth_cm"],
            placement=data.placement,
            vending_hours=saved_hours(request, "requested").label(),
            vendor_consent=request["report_consent"],
            is_demo=False,
            links=data.links,
            assessment=data.assessment,
            assessment_reason=data.assessment_reason,
            evidence_gaps=data.evidence_gaps,
        )
        validate_links(connection, packet)
        case_id = request["evidence_case_id"] or uuid4()
        values = packet.model_dump(exclude={"links"})
        if request["evidence_case_id"]:
            connection.execute(
                update(vending_cases)
                .where(vending_cases.c.id == case_id)
                .values(**values)
            )
        else:
            connection.execute(
                insert(vending_cases).values(
                    id=case_id, created_by=session.account_id, **values
                )
            )
        save_links(connection, case_id, packet.links)
        connection.execute(
            update(spot_requests)
            .where(spot_requests.c.id == request_id)
            .values(
                status="recommended",
                recommended_code=spot.code,
                evidence_case_id=case_id,
                submitted_on=None,
                submission_channel=None,
                submission_reference=None,
            )
        )
        return request_record(connection, get_request(connection, request_id))


@router.post("/requests/{request_id}/submission")
def record_submission(
    request_id: UUID, data: Submission, session: ReviewerWrite
) -> RequestDetail:
    with get_engine().begin() as connection:
        request = get_request(connection, request_id, lock=True)
        if request["status"] != "recommended":
            raise HTTPException(
                409, "Save a recommendation before recording its external submission"
            )
        connection.execute(
            update(spot_requests)
            .where(spot_requests.c.id == request_id)
            .values(status="submitted", **data.model_dump())
        )
        return request_record(connection, get_request(connection, request_id))


@router.post("/requests/{request_id}/decision")
def record_decision(
    request_id: UUID, data: DecisionInput, session: ReviewerWrite
) -> RequestDetail:
    with get_engine().begin() as connection:
        request = get_request(connection, request_id, lock=True)
        allowed = request["status"] in {
            "submitted",
            "more_evidence",
            "alternative_offered",
        }
        correcting = request["status"] == "allotted" and data.outcome == "allotted"
        if not allowed and not correcting:
            raise HTTPException(
                409,
                "Record the external submission before entering an authority decision",
            )
        if data.decision_on < request["submitted_on"]:
            raise HTTPException(
                422, "The decision date cannot precede the submission date"
            )
        if request["decision_id"] is not None:
            previous_date = connection.scalar(
                select(spot_decisions.c.decision_on).where(
                    spot_decisions.c.id == request["decision_id"]
                )
            )
            if data.decision_on < previous_date:
                raise HTTPException(
                    422, "The decision date cannot precede the recorded decision date"
                )

        # Every writer claims the inventory row before checking the active decisions.
        # On PostgreSQL READ COMMITTED, waiters then see any decision the previous writer committed.
        spot = (
            spot_record(get_spot(connection, data.spot_code, lock=True))
            if data.spot_code
            else None
        )
        if spot and spot.is_demo:
            raise HTTPException(
                409, "Demo spots cannot be used for real authority decisions"
            )
        approved = data.approved_hours
        if data.outcome == "allotted" and spot and approved:
            if spot.availability != "confirmed":
                raise HTTPException(
                    409,
                    "Only a spot confirmed in the authority inventory can be allotted",
                )
            if not footprint_fits(request, spot) or not spot.permitted_hours.includes(
                approved
            ):
                raise HTTPException(
                    409,
                    "The decision exceeds the recorded footprint or permitted hours. Check the authority inventory.",
                )
            active = active_spot_allocations(connection, [spot.code], request_id)
            if any(other.overlaps(approved) for other in active.get(spot.code, [])):
                raise HTTPException(
                    409,
                    "This spot already has an active allotment during overlapping hours. Resolve the conflict before recording this decision.",
                )

        decision_id = connection.scalar(
            insert(spot_decisions)
            .values(
                **data.model_dump(exclude={"approved_hours"}),
                request_id=request_id,
                recorded_by=session.account_id,
                landmark=spot.landmark if spot else None,
                locality=spot.locality if spot else None,
                approved_start=minute(approved.start) if approved else None,
                approved_end=minute(approved.end) if approved else None,
            )
            .returning(spot_decisions.c.id)
        )
        connection.execute(
            update(spot_requests)
            .where(spot_requests.c.id == request_id)
            .values(status=data.outcome, decision_id=decision_id)
        )
        return request_record(connection, get_request(connection, request_id))


@router.get("/requests/{request_id}/summary", response_class=HTMLResponse)
def vendor_summary(request_id: UUID, session: ActiveReviewer) -> HTMLResponse:
    with get_engine().connect() as connection:
        request = request_record(connection, get_request(connection, request_id))
    decision = request.decision
    if (
        request.status != "allotted"
        or decision is None
        or decision.approved_hours is None
    ):
        raise HTTPException(
            409, "A vendor summary is available after an official allotment is recorded"
        )
    fields = [
        ("Spot", report_text(decision.spot_code or "")),
        ("Landmark", report_text(decision.landmark or "")),
        ("Locality", report_text(decision.locality or "")),
        ("Approved hours (IST)", escape(decision.approved_hours.label())),
        ("Conditions", report_text(decision.conditions) or "None recorded"),
        ("Authority", report_text(decision.authority)),
        ("Decision date", escape(decision.decision_on.isoformat())),
        ("Official decision reference", escape(decision.official_reference)),
    ]
    if decision.certificate_reference:
        fields.append(
            (
                "Certificate of Vending reference",
                escape(decision.certificate_reference),
            )
        )
    body = (
        "<p>Officially allotted · Authority decision recorded by staff</p><dl>"
        + "".join(f"<dt>{label}</dt><dd>{value}</dd>" for label, value in fields)
        + "</dl>"
    )
    return printable_response("Your vending spot", body)
