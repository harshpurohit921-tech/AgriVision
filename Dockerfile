# Production Dockerfile for AgriVision Backend + AI/CV Engines (CPU-only PyTorch)
# Build context: AgriVision/ (repository root containing backend/ and ai_ml/)
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PYTHONPATH=/app:/app/backend \
    PORT=8000

WORKDIR /app

# Minimal OS libs required by OpenCV headless, Pillow, and ReportLab
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 \
    libgl1 \
    libgomp1 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Install CPU-only PyTorch wheels first to keep image compact & RAM usage predictable
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --upgrade pip && \
    pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision && \
    pip install -r /app/backend/requirements.txt

# Copy backend API and AI/ML inference engines + model artifacts only (no training datasets)
COPY backend/app /app/backend/app
COPY ai_ml/__init__.py /app/ai_ml/__init__.py
COPY ai_ml/engines /app/ai_ml/engines
COPY ai_ml/artifacts /app/ai_ml/artifacts

# Create non-root runtime user & ephemeral scratch directories
RUN useradd --create-home --shell /bin/bash appuser && \
    mkdir -p /app/storage/uploads /app/storage/processed /app/storage/reports && \
    chown -R appuser:appuser /app/storage /app/backend /app/ai_ml
USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
    CMD curl -fsS http://127.0.0.1:${PORT}/health || exit 1

CMD ["sh", "-c", "uvicorn app.main:app --app-dir /app/backend --host 0.0.0.0 --port ${PORT} --workers 1"]
