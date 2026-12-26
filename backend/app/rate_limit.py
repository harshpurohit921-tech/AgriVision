"""
Lightweight, dependency-free thread-safe sliding-window rate limiter for AgriVision.
Keys by authenticated user ID (preferred) or client IP fallback.
Returns HTTP 429 with a Retry-After header when the limit is exceeded.
"""

from __future__ import annotations

import threading
import time
from collections import deque
from fastapi import HTTPException, Request, status

_LOCK = threading.Lock()
_BUCKETS: dict[str, deque[float]] = {}


def check_rate_limit(
    bucket_key: str,
    *,
    limit: int,
    window_seconds: int = 60,
    detail: str = "Rate limit exceeded. Please wait before trying again.",
) -> None:
    """Enforces at most `limit` requests per `window_seconds` for `bucket_key`."""
    if limit <= 0 or window_seconds <= 0:
        return
    now = time.monotonic()
    cutoff = now - window_seconds
    with _LOCK:
        dq = _BUCKETS.get(bucket_key)
        if dq is None:
            dq = deque()
            _BUCKETS[bucket_key] = dq
        while dq and dq[0] <= cutoff:
            dq.popleft()
        if len(dq) >= limit:
            retry_after = max(1, int(window_seconds - (now - dq[0])) + 1)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=detail,
                headers={"Retry-After": str(retry_after)},
            )
        dq.append(now)


def enforce_user_or_ip_rate_limit(
    request: Request,
    scope: str,
    user_id: str | None,
    *,
    limit: int,
    window_seconds: int = 60,
) -> None:
    client_ip = (request.client.host if request.client else "unknown") or "unknown"
    actor = f"user:{user_id}" if user_id else f"ip:{client_ip}"
    check_rate_limit(
        f"{scope}:{actor}",
        limit=limit,
        window_seconds=window_seconds,
        detail=f"Too many requests for {scope}. Limit is {limit} per {window_seconds}s.",
    )


def reset_rate_limits() -> None:
    """Clears in-memory buckets (used by automated tests)."""
    with _LOCK:
        _BUCKETS.clear()
