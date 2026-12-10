# Unified production container (Frontend SPA + FastAPI Backend)
# Works out of the box on Docker, Railway, Fly.io, Render, and Cloud Run.

FROM node:20-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SHEAF_STORAGE_DIR=/tmp/sheaf/jobs \
    SHEAF_DB_PATH=/app/data/sheaf.db \
    SHEAF_STATIC_DIR=/app/static

RUN apt-get update && \
    apt-get install -y --no-install-recommends libglib2.0-0 libgl1 libgomp1 && \
    rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --uid 1000 sheaf
WORKDIR /app

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ .
COPY --from=frontend-build /app/frontend/dist ./static

RUN mkdir -p /app/data /tmp/sheaf/jobs && chown -R sheaf:sheaf /app /tmp/sheaf
USER sheaf

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", 8000)}/api/v1/health')"

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
