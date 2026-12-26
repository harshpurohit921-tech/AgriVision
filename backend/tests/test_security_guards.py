import io
import pytest
from fastapi import HTTPException, UploadFile

from app.rate_limit import check_rate_limit, reset_rate_limits
from app.routers.ai import _read_upload_limited


def test_rate_limit_blocks_after_threshold():
    reset_rate_limits()
    check_rate_limit("test:user1", limit=2, window_seconds=60)
    check_rate_limit("test:user1", limit=2, window_seconds=60)
    with pytest.raises(HTTPException) as exc:
        check_rate_limit("test:user1", limit=2, window_seconds=60)
    assert exc.value.status_code == 429
    assert "Retry-After" in exc.value.headers
    # Different user has independent bucket
    check_rate_limit("test:user2", limit=2, window_seconds=60)
    reset_rate_limits()


@pytest.mark.anyio
async def test_read_upload_limited_rejects_oversized():
    payload = b"a" * (2 * 1024 * 1024 + 10)  # > 2 MiB
    upload = UploadFile(file=io.BytesIO(payload), filename="big.jpg")
    with pytest.raises(HTTPException) as exc:
        await _read_upload_limited(upload, max_bytes=2 * 1024 * 1024, label="Image")
    assert exc.value.status_code == 413


@pytest.mark.anyio
async def test_read_upload_limited_accepts_valid():
    payload = b"ok-bytes"
    upload = UploadFile(file=io.BytesIO(payload), filename="ok.jpg")
    out = await _read_upload_limited(upload, max_bytes=1024, label="Image")
    assert out == payload
