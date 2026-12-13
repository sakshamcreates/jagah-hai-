from fastapi import FastAPI, HTTPException, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.allocation import router as allocation_router
from app.auth import PRIVATE_API, REVIEWER_API, reviewer_auth
from app.auth import router as auth_router
from app.cases import router as cases_router
from app.config import ALLOWED_ORIGINS
from app.db import get_engine
from app.public import router
from app.reviews import public_photos
from app.reviews import router as reviews_router
from app.submissions import router as submissions_router
from app.walkability import router as walkability_router

app = FastAPI(title="Jagah Hai? API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS)
app.include_router(router)
app.include_router(walkability_router)
app.include_router(auth_router)
app.include_router(submissions_router)
app.include_router(reviewer_auth)
app.include_router(reviews_router)
app.include_router(cases_router)
app.include_router(allocation_router)
app.include_router(public_photos)


@app.middleware("http")
async def protect_private_responses(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith((PRIVATE_API + "/", REVIEWER_API + "/")):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, error: RequestValidationError):
    if request.url.path.startswith(PRIVATE_API + "/"):
        return JSONResponse({"detail": "Invalid surveyor request"}, status_code=422)
    if request.url.path.startswith(REVIEWER_API + "/login"):
        return JSONResponse(
            {"detail": "Invalid reviewer sign-in request"}, status_code=422
        )
    return await request_validation_exception_handler(request, error)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready")
def ready() -> dict[str, str]:
    try:
        with get_engine().connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Database unavailable") from None

    return {"status": "ready"}
