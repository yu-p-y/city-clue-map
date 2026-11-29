from __future__ import annotations

import hashlib
import io
import uuid
from dataclasses import dataclass
from pathlib import Path

from fastapi import UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

from app.db import UPLOAD_DIR


MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_IMAGE_PIXELS = 40_000_000
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS


class ImageValidationError(ValueError):
    pass


@dataclass
class StoredImage:
    storage_path: str
    thumbnail_path: str
    width: int
    height: int
    size_bytes: int
    sha256: str
    mime_type: str = "image/jpeg"


def _save_image_bytes(data: bytes) -> StoredImage:
    if not data:
        raise ImageValidationError("图片文件为空")
    if len(data) > MAX_IMAGE_BYTES:
        raise ImageValidationError("单张图片不能超过 10 MB")

    try:
        probe = Image.open(io.BytesIO(data))
        image_format = (probe.format or "").upper()
        if image_format not in ALLOWED_FORMATS:
            raise ImageValidationError("仅支持 JPEG、PNG、WebP 图片")
        probe.verify()
        image = Image.open(io.BytesIO(data))
        image = ImageOps.exif_transpose(image).convert("RGB")
    except ImageValidationError:
        raise
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ImageValidationError("图片内容无法识别或已损坏") from exc

    image.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
    image_name = f"{uuid.uuid4().hex}.jpg"
    thumb_name = f"{uuid.uuid4().hex}_thumb.jpg"
    image_path = Path(UPLOAD_DIR) / image_name
    thumb_path = Path(UPLOAD_DIR) / thumb_name

    image.save(image_path, fmt="JPEG", quality=84, optimize=True)
    thumb = image.copy()
    thumb.thumbnail((480, 480), Image.Resampling.LANCZOS)
    thumb.save(thumb_path, fmt="JPEG", quality=78, optimize=True)

    return StoredImage(
        storage_path=f"uploads/{image_name}",
        thumbnail_path=f"uploads/{thumb_name}",
        width=image.width,
        height=image.height,
        size_bytes=image_path.stat().st_size,
        sha256=hashlib.sha256(data).hexdigest(),
    )


async def process_upload(upload: UploadFile) -> StoredImage:
    data = await upload.read(MAX_IMAGE_BYTES + 1)
    return _save_image_bytes(data)


def process_local_image(path: Path) -> StoredImage:
    return _save_image_bytes(path.read_bytes())


def process_image_bytes(data: bytes) -> StoredImage:
    return _save_image_bytes(data)


def remove_stored_image(stored: StoredImage) -> None:
    for relative_path in (stored.storage_path, stored.thumbnail_path):
        file_path = Path(__file__).resolve().parent.parent / relative_path
        try:
            file_path.unlink(missing_ok=True)
        except OSError:
            pass
