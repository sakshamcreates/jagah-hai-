import os
from io import BytesIO
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import UUID

from PIL import Image, UnidentifiedImageError

from app.config import API_DIR, PRIVATE_PHOTO_DIR

MAX_PHOTO_BYTES = 10 * 1024 * 1024
MAX_PHOTO_PIXELS = 25_000_000
CONTENT_TYPES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


def photo_content_type(photo: bytes) -> str:
    try:
        with Image.open(BytesIO(photo), formats=tuple(CONTENT_TYPES)) as image:
            if image.width * image.height > MAX_PHOTO_PIXELS:
                raise ValueError("Photo must be 25 megapixels or smaller")
            if getattr(image, "is_animated", False):
                raise ValueError("Choose a still photo")
            content_type = CONTENT_TYPES[image.format]
            image.verify()
        with Image.open(BytesIO(photo), formats=tuple(CONTENT_TYPES)) as image:
            image.load()
    except Image.DecompressionBombError:
        raise ValueError("Photo must be 25 megapixels or smaller") from None
    except (UnidentifiedImageError, OSError, SyntaxError, EOFError, OverflowError):
        raise ValueError("Choose a valid JPEG, PNG or WebP photo") from None
    return content_type


def photo_path(key: UUID) -> Path:
    frontend = (API_DIR.parents[1] / "apps" / "web").resolve()
    if PRIVATE_PHOTO_DIR.is_relative_to(frontend):
        raise OSError("Private photo storage cannot be inside the frontend")
    return PRIVATE_PHOTO_DIR / key.hex


def save_photo(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with NamedTemporaryFile(
        dir=path.parent, prefix=".upload-", delete=False
    ) as temporary:
        staging = Path(temporary.name)
        try:
            temporary.write(content)
            temporary.flush()
            os.fsync(temporary.fileno())
            temporary.close()
            os.replace(staging, path)
            directory_fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(directory_fd)
            finally:
                os.close(directory_fd)
        finally:
            staging.unlink(missing_ok=True)
