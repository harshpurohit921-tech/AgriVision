from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "AgriVision API"
    APP_ENV: str = "development"
    DEBUG: bool = True
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    SECRET_KEY: str = "change-me-in-backend-env"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30

    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_ANON_KEY: str = ""
    DATABASE_URL: str = ""

    UPLOAD_DIR: str = "storage/uploads"
    PROCESSED_DIR: str = "storage/processed"
    REPORT_DIR: str = "storage/reports"
    MAX_UPLOAD_SIZE_MB: int = 25

    WEATHER_API_KEY: str = ""
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]
        # Ensure both localhost and 127.0.0.1 Vite origins work in local development
        if self.APP_ENV.lower() == "development":
            for dev_origin in ("http://localhost:5173", "http://127.0.0.1:5173"):
                if dev_origin not in origins:
                    origins.append(dev_origin)
        return origins or ["http://localhost:5173", "http://127.0.0.1:5173"]

    @property
    def supabase_url_clean(self) -> str:
        return self.SUPABASE_URL.strip().rstrip("/")

    @property
    def effective_supabase_api_key(self) -> str:
        """Prefers service-role key server-side; falls back to anon key if unset."""
        if self.SUPABASE_SERVICE_ROLE_KEY.strip():
            return self.SUPABASE_SERVICE_ROLE_KEY.strip()
        if self.SUPABASE_ANON_KEY.strip():
            return self.SUPABASE_ANON_KEY.strip()
        # Read public publishable key from frontend/.env.local only if needed for /auth/v1/user apikey header
        fe_env = PROJECT_ROOT / "frontend" / ".env.local"
        if fe_env.exists():
            for line in fe_env.read_text(encoding="utf-8").splitlines():
                s = line.strip()
                if s.startswith("VITE_SUPABASE_ANON_KEY="):
                    return s.split("=", 1)[1].strip().strip('"').strip("'")
        return ""

    @property
    def sqlalchemy_database_url(self) -> str:
        url = self.DATABASE_URL.strip()
        if url.startswith("postgresql://"):
            return url.replace("postgresql://", "postgresql+psycopg://", 1)
        if url.startswith("postgres://"):
            return url.replace("postgres://", "postgresql+psycopg://", 1)
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
