import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api import auth, health, tools
from app.core.config import settings
from app.core.db import AuthStore
from app.core.security import RateLimitMiddleware, SecurityHeadersMiddleware
from app.core.storage import JobStore

log = logging.getLogger("sheaf")


async def _sweeper(store: JobStore, interval: int):
    while True:
        await asyncio.sleep(interval)
        removed = await asyncio.to_thread(store.sweep)
        if removed:
            log.info("cleanup removed %d expired entries", removed)


@asynccontextmanager
async def lifespan(app: FastAPI):
    store = JobStore(settings.storage_dir, settings.job_ttl_seconds)
    auth_store = AuthStore(settings.db_path, settings.session_ttl_seconds)
    app.state.store = store
    app.state.auth = auth_store
    store.sweep()  # clear anything left behind by a crash
    task = asyncio.create_task(_sweeper(store, settings.sweep_interval_seconds))
    yield
    task.cancel()


app = FastAPI(title=f"{settings.app_name} API", version=settings.version, lifespan=lifespan)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RateLimitMiddleware, requests_per_minute=settings.rate_limit_per_minute)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)
app.include_router(health.router, prefix="/api/v1")
app.include_router(auth.router, prefix="/api/v1")
app.include_router(tools.router, prefix="/api/v1")


def _mount_spa(application: FastAPI, static_root: Path | None) -> None:
    if not static_root:
        return
    root = static_root.resolve()
    index_file = root / "index.html"
    if not index_file.is_file():
        return

    assets_dir = root / "assets"
    if assets_dir.is_dir():
        application.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @application.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (root / full_path).resolve()
        if full_path and candidate.is_file() and candidate.parent == root:
            return FileResponse(candidate)
        return FileResponse(index_file)


_mount_spa(app, settings.static_dir)
