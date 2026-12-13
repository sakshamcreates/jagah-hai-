import hashlib
import hmac
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, insert, select

from app.config import ALLOWED_ORIGINS, SURVEYOR_COOKIE_SECURE
from app.db import get_engine
from app.models import surveyor_accounts, surveyor_sessions

PRIVATE_API = "/api/v1/surveyor"
REVIEWER_API = "/api/v1/reviewer"
COOKIE_NAME = "__Secure-jagah_survey" if SURVEYOR_COOKIE_SECURE else "jagah_survey"
REVIEWER_COOKIE = "__Secure-jagah_review" if SURVEYOR_COOKIE_SECURE else "jagah_review"
SESSION_SECONDS = 8 * 60 * 60
DUMMY_PASSWORD_HASH = "0" * 32 + ":" + "0" * 64
router = APIRouter(prefix=PRIVATE_API)
reviewer_auth = APIRouter(prefix=REVIEWER_API)


def password_digest(password: str, salt: bytes) -> str:
    return hashlib.scrypt(
        password.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=64 * 1024**2, dklen=32
    ).hex()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}:{password_digest(password, salt)}"


def verify_password(password: str, stored: str) -> bool:
    salt, expected = stored.split(":")
    return hmac.compare_digest(password_digest(password, bytes.fromhex(salt)), expected)


@dataclass(frozen=True)
class SurveySession:
    account_id: UUID
    email: str
    token_hash: str
    csrf_token: str


class Credentials(BaseModel):
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=256)


class SessionInfo(BaseModel):
    email: str
    csrf_token: str


def session_token(request: Request, cookie: str) -> str | None:
    token = request.cookies.get(cookie, "")
    return token if re.fullmatch(r"[A-Za-z0-9_-]{43}", token) else None


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def session_csrf(token: str) -> str:
    return hmac.digest(token.encode("ascii"), b"jagah-surveyor-csrf", "sha256").hex()


def require_origin(request: Request) -> None:
    if request.headers.get("origin") not in ALLOWED_ORIGINS:
        raise HTTPException(status_code=403, detail="Request origin is not allowed")


def require_role(request: Request, role: str, cookie: str) -> SurveySession:
    token = session_token(request, cookie)
    if not token:
        raise HTTPException(status_code=401, detail=f"Sign in as a {role}")
    digest = token_digest(token)
    accounts, sessions = surveyor_accounts.c, surveyor_sessions.c
    with get_engine().connect() as connection:
        account = connection.execute(
            select(accounts.id, accounts.email, accounts.role, accounts.active)
            .join(surveyor_sessions, sessions.account_id == accounts.id)
            .where(
                sessions.token_hash == digest,
                sessions.expires_at > datetime.now(timezone.utc),
            )
        ).one_or_none()
    if account is None:
        raise HTTPException(status_code=401, detail="Session expired. Sign in again.")
    if account.role != role or not account.active:
        raise HTTPException(
            status_code=403, detail=f"{role.capitalize()} access is required"
        )
    return SurveySession(account.id, account.email, digest, session_csrf(token))


def require_surveyor(request: Request) -> SurveySession:
    return require_role(request, "surveyor", COOKIE_NAME)


def require_reviewer(request: Request) -> SurveySession:
    return require_role(request, "reviewer", REVIEWER_COOKIE)


ActiveReviewer = Annotated[SurveySession, Depends(require_reviewer)]
ActiveSurveyor = Annotated[SurveySession, Depends(require_surveyor)]


def check_csrf(request: Request, session: SurveySession) -> SurveySession:
    require_origin(request)
    submitted = request.headers.get("x-csrf-token", "")
    if not hmac.compare_digest(submitted.encode(), session.csrf_token.encode()):
        raise HTTPException(status_code=403, detail="Invalid CSRF token")
    return session


def require_csrf(request: Request, session: ActiveSurveyor) -> SurveySession:
    return check_csrf(request, session)


def require_reviewer_csrf(request: Request, session: ActiveReviewer) -> SurveySession:
    return check_csrf(request, session)


SurveyorWrite = Annotated[SurveySession, Depends(require_csrf)]
ReviewerWrite = Annotated[SurveySession, Depends(require_reviewer_csrf)]


@router.post("/login", dependencies=[Depends(require_origin)])
def login(
    credentials: Credentials, request: Request, response: Response
) -> SessionInfo:
    return start_session(
        credentials, request, response, "surveyor", COOKIE_NAME, PRIVATE_API
    )


@reviewer_auth.post("/login", dependencies=[Depends(require_origin)])
def reviewer_login(
    credentials: Credentials, request: Request, response: Response
) -> SessionInfo:
    return start_session(
        credentials, request, response, "reviewer", REVIEWER_COOKIE, REVIEWER_API
    )


def start_session(
    credentials: Credentials,
    request: Request,
    response: Response,
    role: str,
    cookie: str,
    path: str,
) -> SessionInfo:
    email = credentials.email.strip().casefold()
    accounts, sessions = surveyor_accounts.c, surveyor_sessions.c
    with get_engine().connect() as connection:
        account = (
            connection.execute(select(surveyor_accounts).where(accounts.email == email))
            .mappings()
            .one_or_none()
        )

    valid = verify_password(
        credentials.password,
        account["password_hash"] if account else DUMMY_PASSWORD_HASH,
    )
    if not account or not valid or account["role"] != role or not account["active"]:
        raise HTTPException(status_code=401, detail=f"Invalid {role} email or password")

    token = secrets.token_urlsafe(32)
    previous = session_token(request, cookie)
    now = datetime.now(timezone.utc)
    with get_engine().begin() as connection:
        connection.execute(delete(surveyor_sessions).where(sessions.expires_at <= now))
        if previous:
            connection.execute(
                delete(surveyor_sessions).where(
                    sessions.token_hash == token_digest(previous)
                )
            )
        connection.execute(
            insert(surveyor_sessions).values(
                token_hash=token_digest(token),
                account_id=account["id"],
                expires_at=now + timedelta(seconds=SESSION_SECONDS),
            )
        )
    response.set_cookie(
        cookie,
        token,
        max_age=SESSION_SECONDS,
        path=path,
        secure=SURVEYOR_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )
    return SessionInfo(email=email, csrf_token=session_csrf(token))


@router.get("/session")
def session_info(session: ActiveSurveyor) -> SessionInfo:
    return SessionInfo(email=session.email, csrf_token=session.csrf_token)


@reviewer_auth.get("/session")
def reviewer_session(session: ActiveReviewer) -> SessionInfo:
    return SessionInfo(email=session.email, csrf_token=session.csrf_token)


@router.post("/logout", status_code=204)
def logout(session: SurveyorWrite) -> Response:
    return end_session(session, COOKIE_NAME, PRIVATE_API)


@reviewer_auth.post("/logout", status_code=204)
def reviewer_logout(session: ReviewerWrite) -> Response:
    return end_session(session, REVIEWER_COOKIE, REVIEWER_API)


def end_session(session: SurveySession, cookie: str, path: str) -> Response:
    with get_engine().begin() as connection:
        connection.execute(
            delete(surveyor_sessions).where(
                surveyor_sessions.c.token_hash == session.token_hash
            )
        )
    response = Response(status_code=204)
    response.delete_cookie(
        cookie,
        path=path,
        secure=SURVEYOR_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )
    return response
