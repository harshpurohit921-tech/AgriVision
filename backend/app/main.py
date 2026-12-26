import logging
import time

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from .config import get_settings
from .database import check_database_connection
from .routers import ai, farms, fields, intelligence, observations, profiles, reports, scans

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("agrivision.api")

settings = get_settings()

app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description=(
        "AgriVision REST API — farmer authentication, profiles, farms, fields, "
        "GeoJSON boundaries, observations, scans, private Supabase Storage media, "
        "4-mode AI/CV crop health analysis, Sentinel-2 NDVI, Open-Meteo weather, "
        "soil records, and multilingual ReportLab PDF exports."
    ),
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
)

@app.middleware("http")
async def log_requests(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - start) * 1000, 1)
    logger.info(
        "%s %s -> %s (%.1f ms)",
        request.method,
        request.url.path,
        response.status_code,
        duration_ms,
    )
    return response


# Compress large JSON responses (reports, overlays, polygons) to cut transfer latency.
app.add_middleware(GZipMiddleware, minimum_size=1024)

# Register CORSMiddleware AFTER inner middleware so CORS headers are preserved on all responses.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"success": False, "error": exc.detail, "status_code": exc.status_code},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={
            "success": False,
            "error": "Request validation failed.",
            "details": exc.errors(),
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception):
    logger.exception("Unhandled error: %s", type(exc).__name__)
    return JSONResponse(
        status_code=500,
        content={"success": False, "error": "Internal server error."},
    )


@app.get("/health", tags=["Health"])
def health():
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "env": settings.APP_ENV,
        "version": "1.0.0",
    }


@app.get("/health/db", tags=["Health"])
def health_db():
    db_status = check_database_connection()
    return {
        "status": "ok" if db_status["connected"] else "degraded",
        "database": db_status,
        "supabase_url_configured": bool(settings.supabase_url_clean),
        "storage_service_role_configured": bool(settings.SUPABASE_SERVICE_ROLE_KEY.strip()),
    }


app.include_router(profiles.router)
app.include_router(farms.router)
app.include_router(fields.router)
app.include_router(observations.router)
app.include_router(scans.router)
app.include_router(reports.router)
app.include_router(ai.router)
app.include_router(intelligence.router)
