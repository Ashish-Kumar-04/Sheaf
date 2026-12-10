"""Ephemeral job storage.

Every upload lives in its own randomly named directory. Directories are removed
when the job finishes (delete_job) or, as a hard fallback, when they pass the TTL
(sweep). Nothing here is ever served from a public path.
"""
import json
import re
import shutil
import time
import uuid
from pathlib import Path

JOB_ID_RE = re.compile(r"^[0-9a-f]{32}$")
SUFFIX_RE = re.compile(r"^\.[a-z0-9]{1,6}$")
MARKER = ".created"
META_FILE = ".meta.json"


class InvalidJobId(ValueError):
    pass


def sanitize_download_name(name: str, fallback: str = "output.bin") -> str:
    base = Path(name or fallback).name
    cleaned = re.sub(r"[^A-Za-z0-9._ -]+", "_", base).strip(" .")
    return cleaned[:160] or fallback


class JobStore:
    def __init__(self, root: Path, ttl_seconds: int):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.ttl = ttl_seconds

    def create_job(self) -> str:
        job_id = uuid.uuid4().hex
        d = self.root / job_id
        d.mkdir()
        (d / MARKER).write_text(str(time.time()), encoding="utf-8")
        return job_id

    def job_dir(self, job_id: str) -> Path:
        """Resolve a job directory, rejecting anything that is not a generated id."""
        if not isinstance(job_id, str) or not JOB_ID_RE.match(job_id):
            raise InvalidJobId("Invalid job id")
        path = (self.root / job_id).resolve()
        if path.parent != self.root:
            raise InvalidJobId("Invalid job id")
        return path

    def save_file(self, job_id: str, data: bytes, suffix: str = ".bin") -> Path:
        """Store bytes under a random filename. The client's filename is never used on disk."""
        suffix = suffix.lower()
        if not SUFFIX_RE.match(suffix):
            suffix = ".bin"
        d = self.job_dir(job_id)
        if not d.is_dir():
            raise FileNotFoundError(job_id)
        target = d / f"{uuid.uuid4().hex}{suffix}"
        target.write_bytes(data)
        return target

    def save_output(
        self,
        job_id: str,
        data: bytes,
        download_name: str,
        media_type: str,
        preview: dict | None = None,
    ) -> dict:
        suffix = Path(download_name).suffix.lower() or ".bin"
        saved_path = self.save_file(job_id, data, suffix=suffix)
        meta = {
            "disk_name": saved_path.name,
            "download_name": sanitize_download_name(download_name),
            "media_type": media_type,
            "size_bytes": len(data),
            "preview": preview or {},
        }
        d = self.job_dir(job_id)
        (d / META_FILE).write_text(json.dumps(meta), encoding="utf-8")
        return meta

    def get_output(self, job_id: str) -> tuple[Path, dict]:
        d = self.job_dir(job_id)
        meta_path = d / META_FILE
        if not d.is_dir() or not meta_path.is_file():
            raise FileNotFoundError(job_id)
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        file_path = (d / meta["disk_name"]).resolve()
        if file_path.parent != d or not file_path.is_file():
            raise FileNotFoundError(job_id)
        return file_path, meta

    def delete_job(self, job_id: str) -> bool:
        d = self.job_dir(job_id)
        if not d.is_dir():
            return False
        shutil.rmtree(d, ignore_errors=True)
        return True

    def _age(self, d: Path, now: float) -> float:
        marker = d / MARKER
        try:
            created = float(marker.read_text(encoding="utf-8")) if marker.exists() else d.stat().st_mtime
        except (OSError, ValueError):
            created = d.stat().st_mtime
        return now - created

    def sweep(self, now: float | None = None) -> int:
        """Delete expired job directories and stray entries. Returns how many were removed."""
        now = time.time() if now is None else now
        removed = 0
        for child in self.root.iterdir():
            try:
                if child.is_symlink() or child.is_file():
                    child.unlink(missing_ok=True)  # nothing but job directories belongs here
                    removed += 1
                elif child.is_dir() and self._age(child, now) >= self.ttl:
                    shutil.rmtree(child, ignore_errors=True)
                    removed += 1
            except OSError:
                continue
        return removed
