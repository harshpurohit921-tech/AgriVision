import re
import time

import httpx
from fastapi import HTTPException, status

from .config import get_settings

CROP_MEDIA_BUCKET = "crop-media"
REPORTS_BUCKET = "reports"

ALLOWED_IMAGE_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "image/tiff",
    "image/x-tiff",
}
ALLOWED_VIDEO_TYPES = {
    "video/mp4",
    "video/webm",
    "video/quicktime",
}


def sanitize_filename(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "_", name).strip("._")
    return (cleaned[:120] if cleaned else "file")


def _auth_headers(user_token: str) -> dict[str, str]:
    settings = get_settings()
    return {
        "Authorization": f"Bearer {user_token}",
        "apikey": settings.effective_supabase_api_key,
    }


async def upload_object(
    bucket: str,
    user_id: str,
    folder_id: str,
    filename: str,
    content: bytes,
    content_type: str,
    user_token: str,
) -> str:
    """
    Uploads bytes to a private Supabase Storage bucket under `{user_id}/{folder_id}/{ts}_{filename}`
    forwarding the caller's JWT so owner-only RLS policies are enforced.
    """
    settings = get_settings()
    supabase_url = settings.supabase_url_clean
    if not supabase_url:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase Storage is not configured.",
        )

    object_path = f"{user_id}/{folder_id}/{int(time.time() * 1000)}_{sanitize_filename(filename)}"
    headers = _auth_headers(user_token)
    headers["Content-Type"] = content_type
    headers["x-upsert"] = "false"

    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(
            f"{supabase_url}/storage/v1/object/{bucket}/{object_path}",
            content=content,
            headers=headers,
        )

    if resp.status_code not in (200, 201):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Storage upload failed ({resp.status_code}).",
        )
    return object_path


async def create_signed_url(
    bucket: str,
    object_path: str,
    user_token: str,
    expires_in: int = 3600,
) -> str:
    settings = get_settings()
    supabase_url = settings.supabase_url_clean
    headers = _auth_headers(user_token)
    headers["Content-Type"] = "application/json"

    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(
            f"{supabase_url}/storage/v1/object/sign/{bucket}/{object_path}",
            json={"expiresIn": expires_in},
            headers=headers,
        )

    if resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Unable to generate signed URL for this file.",
        )

    signed = resp.json().get("signedURL") or ""
    if signed.startswith("http"):
        return signed
    return f"{supabase_url}/storage/v1{signed}"


async def delete_objects(
    bucket: str,
    object_paths: list[str],
    user_token: str,
) -> None:
    if not object_paths:
        return
    settings = get_settings()
    supabase_url = settings.supabase_url_clean
    headers = _auth_headers(user_token)
    headers["Content-Type"] = "application/json"

    async with httpx.AsyncClient(timeout=10.0) as client:
        await client.request(
            "DELETE",
            f"{supabase_url}/storage/v1/object/{bucket}",
            json={"prefixes": object_paths},
            headers=headers,
        )
