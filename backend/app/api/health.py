from fastapi import APIRouter, Request

from app.core.config import settings

router = APIRouter()


@router.get("/health")
def health(request: Request):
    return {
        "status": "ok",
        "app": settings.app_name,
        "version": settings.version,
        "job_ttl_seconds": settings.job_ttl_seconds,
    }
