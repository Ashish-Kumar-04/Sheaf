"""Server-side document tool execution and ephemeral job download endpoints."""
import json
from pathlib import Path
from typing import Any

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Cookie,
    File,
    Form,
    Header,
    HTTPException,
    Request,
    UploadFile,
)
from fastapi.responses import FileResponse

from app.api.auth import get_optional_user
from app.core.config import settings
from app.core.security import read_validated_upload
from app.core.storage import InvalidJobId
from app.services import office_convert, pdf_optimize, pdf_security, smart_tools

router = APIRouter(tags=["tools"])

TOOL_ACCEPTS: dict[str, set[str]] = {
    "compress-pdf": {"pdf"},
    "resize-pdf": {"pdf"},
    "repair-pdf": {"pdf"},
    "flatten-pdf": {"pdf"},
    "remove-metadata": {"pdf"},
    "optimize-images": {"pdf"},
    "grayscale-pdf": {"pdf"},
    "pdf-to-pdfa": {"pdf"},
    "word-to-pdf": {"doc", "docx"},
    "excel-to-pdf": {"xls", "xlsx"},
    "ppt-to-pdf": {"ppt", "pptx"},
    "webpage-to-pdf": set(),
    "pdf-to-word": {"pdf"},
    "pdf-to-excel": {"pdf"},
    "pdf-to-ppt": {"pdf"},
    "pdf-to-text": {"pdf"},
    "pdf-to-html": {"pdf"},
    "pdf-to-markdown": {"pdf"},
    "pdf-to-csv": {"pdf"},
    "protect-pdf": {"pdf"},
    "unlock-pdf": {"pdf"},
    "redact-pdf": {"pdf"},
    "remove-watermark": {"pdf"},
    "ocr-pdf": {"pdf", "jpg", "jpeg", "png"},
    "image-to-text": {"jpg", "jpeg", "png"},
    "searchable-pdf": {"pdf"},
    "extract-tables": {"pdf"},
    "batch-process": {"pdf"},
    "summarize": {"pdf", "jpg", "jpeg", "png"},
    "detect-language": {"pdf", "jpg", "jpeg", "png"},
}


def _stem(filename: str) -> str:
    return Path(filename).stem or "document"


@router.get("/tools/capabilities")
def capabilities():
    return {
        "max_upload_mb": settings.max_upload_mb,
        "rate_limit_per_minute": settings.rate_limit_per_minute,
        "llm_configured": bool(settings.llm_api_key),
        "server_tools": sorted(TOOL_ACCEPTS.keys()),
    }


@router.post("/jobs/{tool_id}")
async def run_tool_job(
    tool_id: str,
    request: Request,
    files: list[UploadFile] = File(default=[]),
    options: str = Form(default="{}"),
    authorization: str | None = Header(default=None),
    sheaf_session: str | None = Cookie(default=None),
):
    if tool_id not in TOOL_ACCEPTS:
        raise HTTPException(status_code=404, detail=f"Unknown or browser-only server tool '{tool_id}'.")

    try:
        opts: dict[str, Any] = json.loads(options) if options else {}
        if not isinstance(opts, dict):
            opts = {}
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid JSON in options.")

    allowed = TOOL_ACCEPTS[tool_id]
    validated: list[tuple[str, str, bytes]] = []

    if tool_id != "webpage-to-pdf":
        if not files:
            raise HTTPException(status_code=400, detail="At least one file is required.")
        for f in files:
            name, ext, data = await read_validated_upload(f, settings.max_upload_mb, allowed)
            validated.append((name, ext, data))

    store = request.app.state.store
    job_id = store.create_job()

    try:
        preview: dict[str, Any] = {}
        media_type = "application/pdf"
        out_name = "output.pdf"

        if tool_id == "webpage-to-pdf":
            out_bytes, preview = await office_convert.webpage_to_pdf(str(opts.get("url", "")))
            out_name = "webpage.pdf"
        else:
            orig_name, ext, raw = validated[0]
            base = _stem(orig_name)

            if tool_id == "compress-pdf":
                out_bytes, preview = pdf_optimize.compress_pdf(raw, level=str(opts.get("level", "medium")))
                out_name = f"{base}_compressed.pdf"
            elif tool_id == "resize-pdf":
                out_bytes, preview = pdf_optimize.resize_pdf(
                    raw,
                    page_size=str(opts.get("page_size", "A4")),
                    orientation=str(opts.get("orientation", "auto")),
                    custom_width_mm=opts.get("custom_width_mm"),
                    custom_height_mm=opts.get("custom_height_mm"),
                )
                out_name = f"{base}_resized.pdf"
            elif tool_id == "repair-pdf":
                out_bytes, preview = pdf_optimize.repair_pdf(raw)
                out_name = f"{base}_repaired.pdf"
            elif tool_id == "flatten-pdf":
                out_bytes, preview = pdf_optimize.flatten_pdf(raw)
                out_name = f"{base}_flattened.pdf"
            elif tool_id == "remove-metadata":
                out_bytes, preview = pdf_optimize.remove_metadata(raw)
                out_name = f"{base}_clean.pdf"
            elif tool_id == "optimize-images":
                out_bytes, preview = pdf_optimize.optimize_images(
                    raw,
                    max_dim=int(opts.get("max_dim", 1400)),
                    quality=int(opts.get("quality", 72)),
                )
                out_name = f"{base}_optimized.pdf"
            elif tool_id == "grayscale-pdf":
                out_bytes, preview = pdf_optimize.grayscale_pdf(
                    raw,
                    mode=str(opts.get("mode", "full")),
                    dpi=int(opts.get("dpi", 160)),
                )
                out_name = f"{base}_grayscale.pdf"
            elif tool_id == "pdf-to-pdfa":
                out_bytes, preview = pdf_optimize.pdf_to_pdfa(raw)
                out_name = f"{base}_pdfa.pdf"
            elif tool_id == "word-to-pdf":
                out_bytes, preview = office_convert.word_to_pdf(raw, ext)
                out_name = f"{base}.pdf"
            elif tool_id == "excel-to-pdf":
                out_bytes, preview = office_convert.excel_to_pdf(raw, ext, orientation=str(opts.get("orientation", "landscape")))
                out_name = f"{base}.pdf"
            elif tool_id == "ppt-to-pdf":
                out_bytes, preview = office_convert.ppt_to_pdf(raw, ext)
                out_name = f"{base}.pdf"
            elif tool_id == "pdf-to-word":
                out_bytes, preview = office_convert.pdf_to_word(raw)
                out_name = f"{base}.docx"
                media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            elif tool_id == "pdf-to-excel":
                out_bytes, preview = office_convert.pdf_to_excel(raw)
                out_name = f"{base}.xlsx"
                media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            elif tool_id == "pdf-to-ppt":
                out_bytes, preview = office_convert.pdf_to_ppt(raw)
                out_name = f"{base}.pptx"
                media_type = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
            elif tool_id == "pdf-to-text":
                out_bytes, preview = office_convert.pdf_to_text(raw, include_page_headers=bool(opts.get("page_headers", True)))
                out_name = f"{base}.txt"
                media_type = "text/plain; charset=utf-8"
            elif tool_id == "pdf-to-html":
                out_bytes, preview = office_convert.pdf_to_html(raw)
                out_name = f"{base}.html"
                media_type = "text/html; charset=utf-8"
            elif tool_id == "pdf-to-markdown":
                out_bytes, preview = office_convert.pdf_to_markdown(raw)
                out_name = f"{base}.md"
                media_type = "text/markdown; charset=utf-8"
            elif tool_id == "pdf-to-csv":
                out_bytes, csv_name, media_type, preview = office_convert.pdf_to_csv(raw)
                out_name = f"{base}_{csv_name}"
            elif tool_id == "protect-pdf":
                out_bytes, preview = pdf_security.protect_pdf(
                    raw,
                    user_password=str(opts.get("password", "")),
                    owner_password=opts.get("owner_password"),
                    allow_print=bool(opts.get("allow_print", True)),
                    allow_copy=bool(opts.get("allow_copy", False)),
                )
                out_name = f"{base}_protected.pdf"
            elif tool_id == "unlock-pdf":
                out_bytes, preview = pdf_security.unlock_pdf(raw, password=str(opts.get("password", "")))
                out_name = f"{base}_unlocked.pdf"
            elif tool_id == "redact-pdf":
                out_bytes, preview = pdf_security.redact_pdf(
                    raw,
                    terms=opts.get("terms") or [],
                    patterns=opts.get("patterns") or [],
                    boxes=opts.get("boxes") or [],
                )
                out_name = f"{base}_redacted.pdf"
            elif tool_id == "remove-watermark":
                out_bytes, preview = pdf_security.remove_watermark(
                    raw,
                    text_query=str(opts.get("text_query", "")),
                    remove_annotations=bool(opts.get("remove_annotations", True)),
                )
                out_name = f"{base}_nowatermark.pdf"
            elif tool_id in ("ocr-pdf", "image-to-text"):
                out_bytes, preview = smart_tools.ocr_extract(
                    raw,
                    ext,
                    lang=str(opts.get("lang", "en")),
                    force_ocr=bool(opts.get("force_ocr", False)),
                )
                out_name = f"{base}_ocr.txt"
                media_type = "text/plain; charset=utf-8"
            elif tool_id == "searchable-pdf":
                out_bytes, preview = smart_tools.searchable_pdf(raw, lang=str(opts.get("lang", "en")))
                out_name = f"{base}_searchable.pdf"
            elif tool_id == "extract-tables":
                out_bytes, tbl_name, media_type, preview = smart_tools.extract_tables(
                    raw, output_format=str(opts.get("format", "csv"))
                )
                out_name = f"{base}_{tbl_name}"
            elif tool_id == "batch-process":
                batch_inputs = [(n, b) for n, _, b in validated]
                out_bytes, preview = smart_tools.batch_process(
                    batch_inputs,
                    operation=str(opts.get("operation", "compress-pdf")),
                    options=opts,
                )
                out_name = "sheaf_batch.zip"
                media_type = "application/zip"
            elif tool_id == "summarize":
                out_bytes, preview = await smart_tools.summarize_document(
                    raw,
                    ext,
                    max_sentences=int(opts.get("max_sentences", 6)),
                    api_key=str(opts.get("api_key", "")),
                )
                out_name = f"{base}_summary.md"
                media_type = "text/markdown; charset=utf-8"
            elif tool_id == "detect-language":
                out_bytes, preview = smart_tools.detect_language(raw, ext)
                out_name = f"{base}_language.json"
                media_type = "application/json"
            else:
                raise HTTPException(status_code=404, detail="Tool not implemented.")

        meta = store.save_output(job_id, out_bytes, out_name, media_type, preview=preview)

        # Optional signed-in history tracking (metadata only, never document contents)
        user = get_optional_user(request, authorization, sheaf_session)
        if user:
            input_names = [n for n, _, _ in validated] if validated else [str(opts.get("url", "webpage"))]
            request.app.state.auth.add_history(
                user_id=user["id"],
                tool_id=tool_id,
                input_names=input_names,
                output_name=meta["download_name"],
                output_size=meta["size_bytes"],
                status="completed",
                summary=f"{len(input_names)} input(s) -> {meta['size_bytes']} bytes",
            )

        return {
            "job_id": job_id,
            "tool_id": tool_id,
            "filename": meta["download_name"],
            "media_type": meta["media_type"],
            "size_bytes": meta["size_bytes"],
            "download_url": f"/api/v1/jobs/{job_id}/download",
            "preview": meta["preview"],
            "expires_in_seconds": settings.job_ttl_seconds,
        }
    except Exception:
        store.delete_job(job_id)
        raise


@router.get("/jobs/{job_id}/download")
def download_job_output(job_id: str, request: Request, background_tasks: BackgroundTasks):
    store = request.app.state.store
    try:
        file_path, meta = store.get_output(job_id)
    except InvalidJobId:
        raise HTTPException(status_code=400, detail="Invalid job id.")
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Job expired or already downloaded and deleted.")

    background_tasks.add_task(store.delete_job, job_id)
    return FileResponse(
        path=file_path,
        media_type=meta["media_type"],
        filename=meta["download_name"],
        headers={"Cache-Control": "no-store"},
    )


@router.delete("/jobs/{job_id}")
def delete_job(job_id: str, request: Request):
    store = request.app.state.store
    try:
        deleted = store.delete_job(job_id)
    except InvalidJobId:
        raise HTTPException(status_code=400, detail="Invalid job id.")
    return {"deleted": deleted}
