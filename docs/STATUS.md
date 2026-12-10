# Status

A feature is marked done only after it has run on real input and output files.

## Done
- [x] Stage 1: FastAPI app, `/api/v1/health`, ephemeral job store with TTL sweeper, Docker Compose (api + web), Nginx proxy
- [x] Stage 2: Design system (light/dark tokens), homepage, tool search (`/`), categorized cards, favorites & recent tools, en/hi i18n, hero dropzone with file-type suggestions, static pages
- [x] Stage 3: Interactive `PdfViewer` & `PageGrid` (`pdfjs-dist`), upload API with magic-byte & size validation, `document-info` browser tool
- [x] Stage 4–7: All 55 browser-side and server-side tools implemented (`pdf-lib`, `pdfjs-dist`, PyMuPDF, pikepdf, pdfplumber, python-docx, openpyxl, python-pptx, RapidOCR, langdetect) and verified on real files
- [x] Stage 8: Optional SQLite accounts (PBKDF2-HMAC-SHA256) and metadata-only processing history (`/history`)
- [x] Stage 9: Sliding-window rate limiting, defensive security headers, SSRF protection, and Nginx CSP

## Notes
- Docker Desktop build (`docker compose up --build`) was not run in this local environment; local backend + frontend servers and automated test suites are verified.
