import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

DATABASE_URL = os.getenv(
    "DATABASE_URL", "postgresql+psycopg://127.0.0.1:5432/jagah_hai"
)
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    ).split(",")
    if origin.strip()
]

API_DIR = Path(__file__).resolve().parents[1]
PRIVATE_PHOTO_DIR = Path(
    os.getenv("PRIVATE_PHOTO_DIR", API_DIR / ".private-photos")
).expanduser()
if not PRIVATE_PHOTO_DIR.is_absolute():
    PRIVATE_PHOTO_DIR = API_DIR / PRIVATE_PHOTO_DIR
PRIVATE_PHOTO_DIR = PRIVATE_PHOTO_DIR.resolve()

SURVEYOR_COOKIE_SECURE = os.getenv("SURVEYOR_COOKIE_SECURE", "false").lower() == "true"
