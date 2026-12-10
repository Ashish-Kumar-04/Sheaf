"""Upload validation (magic bytes + size), SSRF protection, rate limiting, and security headers."""
import ipaddress
import io
import socket
import time
import zipfile
from collections import defaultdict, deque
from urllib.parse import urlparse

from fastapi import HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

MAX_ZIP_UNCOMPRESSED_BYTES = 250 * 1024 * 1024

MAGIC_SIGNATURES: dict[str, tuple[bytes, ...]] = {
    "pdf": (b"%PDF-",),
    "jpg": (b"\xff\xd8\xff",),
    "jpeg": (b"\xff\xd8\xff",),
    "png": (b"\x89PNG\r\n\x1a\n",),
    "docx": (b"PK\x03\x04", b"PK\x05\x06"),
    "xlsx": (b"PK\x03\x04", b"PK\x05\x06"),
    "pptx": (b"PK\x03\x04", b"PK\x05\x06"),
    "doc": (b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1",),
    "xls": (b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1",),
    "ppt": (b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1",),
}

OOXML_REQUIRED_PREFIX = {
    "docx": "word/",
    "xlsx": "xl/",
    "pptx": "ppt/",
}


def detect_extension(filename: str | None) -> str:
    if not filename or "." not in filename:
        return ""
    return filename.rsplit(".", 1)[-1].lower().strip()


def validate_magic_bytes(data: bytes, ext: str, allowed_exts: set[str]) -> str:
    """Verify file bytes match an allowed extension and are safe to parse."""
    ext = ext.lower()
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported file type '.{ext or 'unknown'}'. Allowed: {', '.join(sorted(allowed_exts))}",
        )
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    if ext == "pdf":
        # PDF spec allows header within first 1024 bytes.
        if b"%PDF-" not in data[:1024]:
            raise HTTPException(status_code=415, detail="File failed PDF magic-byte validation (%PDF- header missing).")
        return ext

    if ext in ("jpg", "jpeg", "png", "doc", "xls", "ppt"):
        sigs = MAGIC_SIGNATURES[ext]
        if not any(data.startswith(sig) for sig in sigs):
            raise HTTPException(status_code=415, detail=f"File content does not match .{ext} signature.")
        return ext

    if ext in ("docx", "xlsx", "pptx"):
        sigs = MAGIC_SIGNATURES[ext]
        if not any(data.startswith(sig) for sig in sigs):
            raise HTTPException(status_code=415, detail=f"File content does not match .{ext} Office archive signature.")
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                infos = zf.infolist()
                total_uncompressed = sum(i.file_size for i in infos)
                if total_uncompressed > MAX_ZIP_UNCOMPRESSED_BYTES:
                    raise HTTPException(status_code=400, detail="Archive expands past safety limit.")
                names = {i.filename for i in infos}
                prefix = OOXML_REQUIRED_PREFIX[ext]
                if not any(n.startswith(prefix) for n in names):
                    raise HTTPException(status_code=415, detail=f"Archive is not a valid .{ext} document.")
        except zipfile.BadZipFile:
            raise HTTPException(status_code=415, detail=f"Corrupted .{ext} archive.")
        return ext

    if ext in ("txt", "md", "html", "htm", "csv"):
        if b"\x00" in data[:4096]:
            raise HTTPException(status_code=415, detail=f"Binary data found in .{ext} text upload.")
        return ext

    raise HTTPException(status_code=415, detail=f"Unsupported file extension '.{ext}'.")


async def read_validated_upload(upload: UploadFile, max_mb: int, allowed_exts: set[str]) -> tuple[str, str, bytes]:
    """Stream-read an UploadFile enforcing max_mb and magic bytes."""
    max_bytes = max_mb * 1024 * 1024
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail=f"File exceeds {max_mb} MB upload limit.")
        chunks.append(chunk)
    data = b"".join(chunks)
    ext = detect_extension(upload.filename)
    # Fallback magic sniffing if filename lacked extension
    if not ext and b"%PDF-" in data[:1024] and "pdf" in allowed_exts:
        ext = "pdf"
    validated_ext = validate_magic_bytes(data, ext, allowed_exts)
    return upload.filename or f"upload.{validated_ext}", validated_ext, data


def validate_public_url(raw_url: str) -> str:
    """Ensure URL is public http/https and does not resolve to private/loopback/metadata IPs."""
    url = (raw_url or "").strip()
    if not url:
        raise HTTPException(status_code=400, detail="URL is required.")
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Invalid http/https URL.")
    host = parsed.hostname
    if host.lower() in {"localhost", "127.0.0.1", "::1", "0.0.0.0"} or host.lower().endswith(".local"):
        raise HTTPException(status_code=400, detail="Private or local addresses are not allowed.")
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror:
        raise HTTPException(status_code=400, detail=f"Could not resolve host '{host}'.")
    for info in infos:
        ip_str = info[4][0].split("%")[0]
        ip = ipaddress.ip_address(ip_str)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
            raise HTTPException(status_code=400, detail="Target host resolves to a restricted IP range.")
    return url


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Simple per-IP sliding-window rate limiter."""

    def __init__(self, app, requests_per_minute: int = 120):
        super().__init__(app)
        self.limit = requests_per_minute
        self.buckets: dict[str, deque[float]] = defaultdict(deque)

    async def dispatch(self, request: Request, call_next):
        if self.limit <= 0 or request.url.path == "/api/v1/health":
            return await call_next(request)
        client_ip = request.client.host if request.client else "unknown"
        now = time.monotonic()
        bucket = self.buckets[client_ip]
        cutoff = now - 60.0
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= self.limit:
            retry_after = max(1, int(60 - (now - bucket[0])))
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please wait a moment and try again."},
                headers={"Retry-After": str(retry_after)},
            )
        bucket.append(now)
        return await call_next(request)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Attach baseline defensive HTTP headers to all API responses."""

    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        return response
