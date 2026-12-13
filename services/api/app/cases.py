import re
from datetime import date
from html import escape
from secrets import token_urlsafe
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import delete, insert, select, update
from sqlalchemy.engine import Connection, RowMapping

from app.auth import REVIEWER_API, ActiveReviewer, ReviewerWrite
from app.db import get_engine
from app.models import (
    case_observations,
    observation_reviews,
    observations,
    spot_requests,
    vending_cases,
)
from app.public import IST
from app.reviews import CATEGORY_LABELS, ReviewReading, image_response, readings_query

router = APIRouter(prefix=REVIEWER_API + "/cases")
ReadingKind = Literal["existing_stall", "proposed_layout", "background"]
Assessment = Literal["needs_more_evidence", "supports_layout", "does_not_support"]
CaseStatus = Literal["draft", "ready_to_submit", "submitted", "response_recorded"]
ShortText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)
]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Dimension = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]

LAYOUT_GAP = (
    "Measure usable walking width on site with the proposed stall footprint and "
    "placement marked out, during the proposed vending hours."
)
READING_LABELS = {
    "existing_stall": "Existing stall in place",
    "proposed_layout": "Proposed layout measured on site",
    "background": "Background conditions only",
}
ASSESSMENT_LABELS = {
    "needs_more_evidence": "Needs more evidence",
    "supports_layout": "Supports proposed layout",
    "does_not_support": "Does not support proposed layout",
}


class CaseFields(BaseModel):
    proposed_location: ShortText
    spot_type: Literal["current", "alternative"]
    stall_width_cm: Dimension
    stall_depth_cm: Dimension
    placement: ShortText
    vending_hours: ShortText
    vendor_consent: bool = Field(strict=True)
    is_demo: bool = Field(strict=True)
    assessment: Assessment
    assessment_reason: LongText = ""
    evidence_gaps: LongText = ""


class Link(BaseModel):
    observation_id: UUID
    reading_kind: ReadingKind


class CaseInput(CaseFields):
    links: list[Link] = Field(max_length=100)


class LinkedReading(ReviewReading):
    reading_kind: ReadingKind


class CaseSummary(BaseModel):
    id: UUID
    proposed_location: str
    status: CaseStatus
    is_demo: bool


class CaseDetail(CaseFields):
    id: UUID
    status: CaseStatus
    effective_assessment: Assessment
    layout_gap: str | None
    links: list[LinkedReading]
    submitted_on: date | None
    submission_channel: str | None
    submission_reference: str | None
    response_on: date | None
    authority_response: str | None
    authority_reference: str | None


class DraftTracking(BaseModel):
    status: Literal["draft", "ready_to_submit"]


class SubmissionTracking(BaseModel):
    status: Literal["submitted"]
    submitted_on: date
    submission_channel: ShortText
    submission_reference: LongText = ""


class ResponseTracking(BaseModel):
    status: Literal["response_recorded"]
    response_on: date
    authority_response: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)
    ]
    authority_reference: LongText = ""


Tracking = Annotated[
    DraftTracking | SubmissionTracking | ResponseTracking, Field(discriminator="status")
]

TRANSITIONS = {
    "draft": {"ready_to_submit"},
    "ready_to_submit": {"draft", "submitted"},
    "submitted": {"submitted", "response_recorded"},
    "response_recorded": {"response_recorded"},
}


def case_row(
    connection: Connection, case_id: UUID, *, lock: bool = False
) -> RowMapping:
    statement = select(vending_cases).where(vending_cases.c.id == case_id)
    if lock:
        statement = statement.with_for_update()
    record = connection.execute(statement).mappings().one_or_none()
    if record is None:
        raise HTTPException(status_code=404, detail="Case not found")
    return record


def detail(connection: Connection, record: RowMapping) -> CaseDetail:
    link = case_observations.c
    rows = connection.execute(
        readings_query()
        .add_columns(link.reading_kind)
        .join(case_observations, link.observation_id == observations.c.id)
        .where(link.case_id == record["id"])
        .order_by(observations.c.captured_at, observations.c.id)
    ).mappings()
    evidence = [LinkedReading.model_validate(row) for row in rows]
    measured = any(
        row.reading_kind == "proposed_layout" and row.usable_width_cm is not None
        for row in evidence
    )
    return CaseDetail(
        **record,
        links=evidence,
        effective_assessment=record["assessment"]
        if measured
        else "needs_more_evidence",
        layout_gap=None if measured else LAYOUT_GAP,
    )


def validate_links(connection: Connection, data: CaseInput) -> None:
    by_id = {link.observation_id: link.reading_kind for link in data.links}
    if len(by_id) != len(data.links):
        raise HTTPException(status_code=422, detail="Link each observation only once")
    o, review = observations.c, observation_reviews.c
    selected = connection.execute(
        select(o.id, o.usable_width_cm, o.is_demo)
        .join(observation_reviews, review.observation_id == o.id)
        .where(o.id.in_(by_id))
    ).all()
    if len(selected) != len(by_id):
        raise HTTPException(
            status_code=422, detail="Link only observations verified for a case"
        )
    if any(row.is_demo != data.is_demo for row in selected):
        raise HTTPException(
            status_code=422,
            detail="Demo cases link only demo readings. Real cases link only real readings.",
        )
    if data.assessment == "supports_layout" and not any(
        by_id[row.id] == "proposed_layout"
        and row.usable_width_cm is not None
        and row.usable_width_cm > 0
        for row in selected
    ):
        raise HTTPException(
            status_code=422,
            detail="A positive assessment needs a measured, nonzero width for the proposed layout. "
            + LAYOUT_GAP,
        )
    if data.assessment != "needs_more_evidence" and not data.assessment_reason:
        raise HTTPException(
            status_code=422, detail="Record the reason for this assessment"
        )


def require_standalone_case(connection: Connection, case_id: UUID) -> None:
    if connection.scalar(
        select(spot_requests.c.id).where(spot_requests.c.evidence_case_id == case_id)
    ):
        raise HTTPException(409, "Manage this evidence report from its vending request")


def save_links(connection: Connection, case_id: UUID, links: list[Link]) -> None:
    connection.execute(
        delete(case_observations).where(case_observations.c.case_id == case_id)
    )
    if links:
        connection.execute(
            insert(case_observations),
            [{"case_id": case_id, **link.model_dump()} for link in links],
        )


@router.get("")
def list_cases(session: ActiveReviewer) -> list[CaseSummary]:
    c = vending_cases.c
    with get_engine().connect() as connection:
        rows = connection.execute(
            select(c.id, c.proposed_location, c.status, c.is_demo)
            .where(
                ~select(spot_requests.c.id)
                .where(spot_requests.c.evidence_case_id == c.id)
                .exists()
            )
            .order_by(c.proposed_location, c.id)
        )
        return [CaseSummary.model_validate(row._mapping) for row in rows]


@router.post("", status_code=201)
def create_case(data: CaseInput, session: ReviewerWrite) -> CaseDetail:
    with get_engine().begin() as connection:
        validate_links(connection, data)
        case_id = uuid4()
        connection.execute(
            insert(vending_cases).values(
                id=case_id,
                created_by=session.account_id,
                **data.model_dump(exclude={"links"}),
            )
        )
        save_links(connection, case_id, data.links)
        return detail(connection, case_row(connection, case_id))


@router.get("/{case_id}")
def get_case(case_id: UUID, session: ActiveReviewer) -> CaseDetail:
    with get_engine().connect() as connection:
        return detail(connection, case_row(connection, case_id))


@router.put("/{case_id}")
def update_case(case_id: UUID, data: CaseInput, session: ReviewerWrite) -> CaseDetail:
    with get_engine().begin() as connection:
        require_standalone_case(connection, case_id)
        case_row(connection, case_id, lock=True)
        validate_links(connection, data)
        connection.execute(
            update(vending_cases)
            .where(vending_cases.c.id == case_id)
            .values(**data.model_dump(exclude={"links"}))
        )
        save_links(connection, case_id, data.links)
        return detail(connection, case_row(connection, case_id))


@router.post("/{case_id}/tracking")
def track_case(case_id: UUID, data: Tracking, session: ReviewerWrite) -> CaseDetail:
    with get_engine().begin() as connection:
        require_standalone_case(connection, case_id)
        record = case_row(connection, case_id, lock=True)
        if data.status not in TRANSITIONS[record["status"]]:
            raise HTTPException(
                status_code=409, detail="This status change is unavailable"
            )
        if (
            isinstance(data, ResponseTracking)
            and data.response_on < record["submitted_on"]
        ):
            raise HTTPException(
                status_code=422,
                detail="The response date cannot precede the submission date",
            )
        connection.execute(
            update(vending_cases)
            .where(vending_cases.c.id == case_id)
            .values(**data.model_dump())
        )
        return detail(connection, case_row(connection, case_id))


def require_consent(record: RowMapping) -> None:
    if not record["is_demo"] and not record["vendor_consent"]:
        raise HTTPException(
            status_code=403,
            detail="Record vendor consent before opening a report for sharing",
        )


@router.get("/{case_id}/report/photos/{observation_id}")
def report_photo(
    case_id: UUID, observation_id: UUID, session: ActiveReviewer
) -> FileResponse:
    r, link = observation_reviews.c, case_observations.c
    with get_engine().connect() as connection:
        require_consent(case_row(connection, case_id))
        key = connection.scalar(
            select(r.redacted_photo_key)
            .join(case_observations, link.observation_id == r.observation_id)
            .where(link.case_id == case_id, link.observation_id == observation_id)
        )
    return image_response(key, "image/jpeg")


def report_text(value: str) -> str:
    value = re.sub(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", "[contact removed]", value)
    value = re.sub(
        r"(?<!\w)(?:\+91[ -]?)?[6-9][0-9]{4}[ -]?[0-9]{5}(?!\w)",
        "[contact removed]",
        value,
    )
    return escape(value)


def evidence_html(case_id: UUID, row: LinkedReading) -> str:
    width = (
        "Not measured" if row.usable_width_cm is None else f"{row.usable_width_cm} cm"
    )
    if row.usable_width_cm == 0:
        width += " · Fully blocked"
    when = row.captured_at.astimezone(IST).strftime("%d %b %Y, %H:%M IST")
    photo = ""
    if row.redacted_at:
        path = f"{REVIEWER_API}/cases/{case_id}/report/photos/{row.id}"
        photo = f'<figure><img src="{path}" alt="Approved redacted survey photo"><figcaption>Approved redacted photo</figcaption></figure>'
    demo = "<strong>Demo data</strong>" if row.is_demo else ""
    category = CATEGORY_LABELS[row.category] if row.category else ""
    return f"""<article><h3>{report_text(row.point_code)} · {report_text(row.landmark)}</h3>
      <p>{report_text(row.corridor_name)} · {report_text(row.road_side)} side {demo}</p>
      <p>{when} · {escape(row.time_slot.capitalize())} · {READING_LABELS[row.reading_kind]}</p>
      <p><strong>Usable walking width</strong> {width} · {escape(category)}</p>{photo}</article>"""


def report_html(case: CaseDetail, nonce: str) -> str:
    demo = "<p><strong>Demo data · Synthetic case</strong></p>" if case.is_demo else ""
    spot_type = "Current spot" if case.spot_type == "current" else "Alternative spot"
    evidence = (
        "".join(evidence_html(case.id, row) for row in case.links)
        or "<p>No verified readings linked.</p>"
    )
    assessment = ASSESSMENT_LABELS[case.effective_assessment]
    gaps = "".join(
        f"<p>{report_text(gap)}</p>"
        for gap in (case.layout_gap, case.evidence_gaps)
        if gap
    )
    findings = (
        f"<p>{report_text(case.assessment_reason)}</p>"
        if case.assessment_reason
        else ""
    )
    return print_html(
        "Vending case evidence report",
        f"""<p>Jagah Hai? · Case {case.id}</p>{demo}
<h2>Proposed spot</h2><dl>
<dt>Location</dt><dd>{report_text(case.proposed_location)}</dd><dt>Spot type</dt><dd>{spot_type}</dd>
<dt>Stall footprint</dt><dd>{case.stall_width_cm} cm wide × {case.stall_depth_cm} cm deep</dd>
<dt>Placement</dt><dd>{report_text(case.placement)}</dd><dt>Vending hours</dt><dd>{report_text(case.vending_hours)} (IST)</dd>
</dl>
<h2>Reviewer assessment</h2><p><strong>{assessment}</strong></p>{findings}
<p>This is the reviewer’s assessment. Authority decisions are recorded separately.</p>
<h2>Evidence gaps</h2>{gaps or "<p>None recorded.</p>"}
<h2>Verified observations</h2>{evidence}
""",
        nonce,
    )


def print_html(title: str, body: str, nonce: str) -> str:
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(title)} | Jagah Hai?</title><style>
body {{ font: 16px/1.5 system-ui,sans-serif; color: #18241b; max-width: 50rem; padding: 1rem; margin: auto; overflow-wrap: anywhere }}
h1, h2, h3 {{ line-height: 1.2 }}
dl {{ display: grid; gap: .35rem; grid-template-columns: max-content 1fr }}
dt {{ font-weight: 700 }} dd {{ margin: 0 }} p {{ white-space: pre-wrap }}
article {{ border-top: 1px solid #748379; margin-block: .8rem }}
figure {{ margin: .5rem 0 }} img {{ display: block; max-width: 100%; max-height: 15rem }}
button {{ font: inherit; padding: .5rem .8rem }}
@page {{ margin: 14mm }}
@media print {{
  .screen-only {{ display: none }}
  body {{ padding: 0; max-width: none; font-size: 11pt; line-height: 1.35 }}
  h1 {{ font-size: 20pt; margin: 0 0 0.4em }}
  h2 {{ font-size: 15pt; margin: 0.65em 0 0.35em }}
  h3 {{ font-size: 12pt; margin: 0.45em 0 0.3em }}
  h2, h3 {{ break-after: avoid }}
  p, dl, figure {{ margin-block: 0.35em }}
  article {{ margin-block: 0.55em; break-inside: avoid }}
  figure {{ break-inside: avoid }}
  img {{ max-height: 34mm }}
}}
</style></head><body>
<button type="button" class="screen-only" id="print">Print / Save as PDF</button>
<h1>{escape(title)}</h1>{body}
<script nonce="{nonce}">document.getElementById('print').addEventListener('click', () => window.print());</script>
</body></html>"""


@router.get("/{case_id}/report", response_class=HTMLResponse)
def report(case_id: UUID, session: ActiveReviewer) -> HTMLResponse:
    with get_engine().connect() as connection:
        record = case_row(connection, case_id)
        require_consent(record)
        case = detail(connection, record)
    return print_response(lambda nonce: report_html(case, nonce))


def printable_response(title: str, body: str) -> HTMLResponse:
    return print_response(lambda nonce: print_html(title, body, nonce))


def print_response(render) -> HTMLResponse:
    nonce = token_urlsafe(18)
    return HTMLResponse(
        render(nonce),
        headers={
            "Content-Security-Policy": (
                "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; "
                f"script-src 'nonce-{nonce}'; base-uri 'none'; frame-ancestors 'none'"
            ),
            "Referrer-Policy": "no-referrer",
        },
    )
