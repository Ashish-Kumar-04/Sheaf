# Architecture

- **Browser-side tools** (`pdf-lib`, `pdfjs-dist`, `jszip`, `marked`, `DOMPurify`): organize, merge, split, rotate, reorder, delete, extract, duplicate, insert, reverse pages, images/text/markdown/HTML to PDF, PDF to JPG/PNG, interactive text/shapes/highlights/drawing/signatures/watermarks/page numbers/headers & footers, and document info. Files never leave the device.
- **Server-side tools** (FastAPI + PyMuPDF, pikepdf, pdfplumber, python-docx, openpyxl, python-pptx, RapidOCR, langdetect): compress, resize, repair, flatten, remove metadata, optimize images, grayscale, PDF/A-2b archival, Office <-> PDF, webpage to PDF (with SSRF guard), PDF to text/HTML/Markdown/CSV, protect/unlock/redact/remove watermark, OCR, searchable PDF, table extraction, batch ZIP processing, summarization, and language detection.
- **Job store** (`backend/app/core/storage.py`): one random 32-hex directory per job, deleted immediately after download or after `SHEAF_JOB_TTL_SECONDS`; a sweeper runs every `SHEAF_SWEEP_INTERVAL_SECONDS` and at startup. Client filenames are never used on disk.
- **Security**: upload cap (`SHEAF_MAX_UPLOAD_MB`), magic-byte validation, OOXML zip-bomb protection, SSRF private-IP blocking, per-IP sliding-window rate limiter, defensive HTTP security headers, and Nginx CSP.
- **Optional accounts & history** (`backend/app/core/db.py`): SQLite-backed PBKDF2-HMAC-SHA256 authentication and metadata-only processing history. Everything works logged out.

## Environment variables
| Name | Default | Purpose |
|---|---|---|
| SHEAF_STORAGE_DIR | ./storage/jobs | Where ephemeral job directories live |
| SHEAF_DB_PATH | ./storage/sheaf.db | SQLite path for optional accounts & metadata history |
| SHEAF_JOB_TTL_SECONDS | 1800 | Hard deletion deadline |
| SHEAF_SWEEP_INTERVAL_SECONDS | 60 | Sweep frequency |
| SHEAF_MAX_UPLOAD_MB | 100 | Upload cap enforced per file |
| SHEAF_RATE_LIMIT_PER_MINUTE | 120 | Per-IP API rate limit |
| SHEAF_LLM_API_KEY | "" | Optional OpenAI-compatible bearer key for AI summaries |
| SHEAF_CORS_ORIGINS | ["http://localhost:5173","http://localhost:8080"] | Allowed origins |

## API
- `GET /api/v1/health` — health, version, and job TTL
- `GET /api/v1/tools/capabilities` — supported server tools and limits
- `POST /api/v1/jobs/{tool_id}` — run a server-side tool with magic-byte validation
- `GET /api/v1/jobs/{job_id}/download` — download result and delete job directory
- `DELETE /api/v1/jobs/{job_id}` — immediately delete job directory
- `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/session`, `GET /api/v1/auth/me`, `DELETE /api/v1/auth/me`
- `GET /api/v1/history`, `POST /api/v1/history`, `DELETE /api/v1/history/{item_id}`, `DELETE /api/v1/history`
