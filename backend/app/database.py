import logging
from collections.abc import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings

logger = logging.getLogger("agrivision.database")


class Base(DeclarativeBase):
    pass


_engine = None
_SessionLocal = None


def get_engine():
    global _engine, _SessionLocal
    if _engine is None:
        settings = get_settings()
        db_url = settings.sqlalchemy_database_url
        if not db_url:
            raise RuntimeError("DATABASE_URL is not configured in backend/.env")
        connect_args = {}
        if db_url.startswith("sqlite"):
            connect_args["check_same_thread"] = False
        _engine = create_engine(
            db_url,
            pool_pre_ping=True,
            future=True,
            connect_args=connect_args,
        )
        _SessionLocal = sessionmaker(
            autocommit=False, autoflush=False, bind=_engine, future=True
        )
    return _engine


def get_session_factory():
    if _SessionLocal is None:
        get_engine()
    return _SessionLocal


def get_db() -> Generator[Session, None, None]:
    session_factory = get_session_factory()
    db = session_factory()
    try:
        yield db
    finally:
        db.close()


def check_database_connection() -> dict:
    settings = get_settings()
    if not settings.sqlalchemy_database_url:
        return {"connected": False, "detail": "DATABASE_URL not configured"}
    try:
        engine = get_engine()
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"connected": True, "detail": "ok"}
    except Exception as exc:
        logger.warning("Database health check failed: %s", type(exc).__name__)
        return {"connected": False, "detail": f"connection_error: {type(exc).__name__}"}
