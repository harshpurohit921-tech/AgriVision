from dataclasses import dataclass
import hashlib
import logging
import threading
import time

import httpx
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import get_settings

logger = logging.getLogger("agrivision.auth")
bearer_scheme = HTTPBearer(auto_error=False)

# Short-lived in-memory verified-token cache (stores SHA-256 hash ONLY — never raw tokens).
# Eliminates repeated ~250–450 ms round-trips to Supabase /auth/v1/user on API bursts.
_TOKEN_CACHE_TTL_S = 45.0
_TOKEN_CACHE_MAX = 512
_CACHE_LOCK = threading.Lock()
_TOKEN_CACHE: dict[str, tuple[float, "AuthenticatedUser"]] = {}


@dataclass(frozen=True)
class AuthenticatedUser:
    id: str
    email: str | None
    phone: str | None
    token: str
    user_metadata: dict


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _get_cached_user(token_hash: str) -> AuthenticatedUser | None:
    now = time.monotonic()
    with _CACHE_LOCK:
        entry = _TOKEN_CACHE.get(token_hash)
        if not entry:
            return None
        expires_at, user = entry
        if now > expires_at:
            _TOKEN_CACHE.pop(token_hash, None)
            return None
        return user


def _set_cached_user(token_hash: str, user: AuthenticatedUser) -> None:
    now = time.monotonic()
    with _CACHE_LOCK:
        if len(_TOKEN_CACHE) >= _TOKEN_CACHE_MAX:
            expired = [k for k, (exp, _) in _TOKEN_CACHE.items() if now > exp]
            for k in expired:
                _TOKEN_CACHE.pop(k, None)
            if len(_TOKEN_CACHE) >= _TOKEN_CACHE_MAX:
                _TOKEN_CACHE.clear()
        _TOKEN_CACHE[token_hash] = (now + _TOKEN_CACHE_TTL_S, user)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthenticatedUser:
    """
    Verifies the caller's Supabase access token against Supabase Auth `/auth/v1/user`
    with a short 45-second SHA-256-keyed cache to avoid redundant remote round-trips.
    """
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credentials.credentials.strip()
    token_hash = _hash_token(token)
    cached_user = _get_cached_user(token_hash)
    if cached_user is not None:
        return cached_user

    settings = get_settings()
    supabase_url = settings.supabase_url_clean
    api_key = settings.effective_supabase_api_key

    if not supabase_url or not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase authentication is not configured on the backend.",
        )

    last_exc: Exception | None = None
    resp = None
    for attempt in range(2):
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.get(
                    f"{supabase_url}/auth/v1/user",
                    headers={
                        "Authorization": f"Bearer {token}",
                        "apikey": api_key,
                    },
                )
            break
        except httpx.RequestError as exc:
            last_exc = exc
            if attempt == 0:
                logger.warning("Supabase Auth verification transient error (%s), retrying...", type(exc).__name__)
                continue
            logger.error("Supabase Auth verification unreachable: %s", type(exc).__name__)

    if resp is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to reach authentication service.",
        ) from last_exc

    if resp.status_code != 200:
        # Safe diagnostic log: logs ONLY status code, NEVER tokens, headers, or secrets
        logger.warning(
            "Supabase Auth /auth/v1/user rejected token (HTTP %s).",
            resp.status_code,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session has expired or is invalid. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = resp.json()
    user_id = payload.get("id")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticated token missing user identifier.",
        )

    user = AuthenticatedUser(
        id=str(user_id),
        email=payload.get("email"),
        phone=payload.get("phone"),
        token=token,
        user_metadata=payload.get("user_metadata") or {},
    )
    _set_cached_user(token_hash, user)
    return user
