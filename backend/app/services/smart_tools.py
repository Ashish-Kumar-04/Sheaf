"""Server-side OCR, table extraction, batch processing, summarization, and language detection."""
import csv
import io
import json
import math
import re
import unicodedata
import zipfile
from collections import Counter
from functools import lru_cache
from typing import Any

import pymupdf as fitz
import httpx
import numpy as np
import openpyxl
from fastapi import HTTPException
from langdetect import DetectorFactory, detect_langs
from openpyxl.styles import Font as XlFont, PatternFill
from PIL import Image
from rapidocr_onnxruntime import RapidOCR

from app.core.config import settings
from app.services import office_convert, pdf_optimize, pdf_security

DetectorFactory.seed = 0


@lru_cache(maxsize=1)
def _get_ocr() -> RapidOCR:
    return RapidOCR()


def _run_ocr_on_pil(im: Image.Image) -> tuple[str, list[dict[str, Any]]]:
    rgb = im.convert("RGB")
    arr = np.array(rgb)
    ocr = _get_ocr()
    result, _ = ocr(arr)
    if not result:
        return "", []
    lines: list[str] = []
    items: list[dict[str, Any]] = []
    for box, text, score in result:
        t = (text or "").strip()
        if t:
            lines.append(t)
            items.append({"box": box, "text": t, "confidence": float(score)})
    return "\n".join(lines), items


def ocr_extract(data: bytes, ext: str, lang: str = "en", force_ocr: bool = False) -> tuple[bytes, dict]:
    ext = ext.lower()
    if ext in ("jpg", "jpeg", "png"):
        im = Image.open(io.BytesIO(data))
        text, items = _run_ocr_on_pil(im)
        return text.encode("utf-8"), {
            "pages": 1,
            "lang": lang,
            "engine": "rapidocr",
            "lines_detected": len(items),
            "text_preview": text[:12000],
        }

    doc = fitz.open(stream=data, filetype="pdf")
    page_texts: list[str] = []
    ocr_pages = 0
    for idx, page in enumerate(doc, start=1):
        native = "" if force_ocr else page.get_text("text").strip()
        if len(native) >= 30 and not force_ocr:
            page_texts.append(f"--- Page {idx} (text layer) ---\n{native}")
        else:
            pix = page.get_pixmap(dpi=200, alpha=False)
            im = Image.open(io.BytesIO(pix.tobytes("png")))
            ocr_txt, _ = _run_ocr_on_pil(im)
            ocr_pages += 1
            page_texts.append(f"--- Page {idx} (OCR) ---\n{ocr_txt}")
    pages = len(doc)
    doc.close()
    combined = "\n\n".join(page_texts).strip()
    return combined.encode("utf-8"), {
        "pages": pages,
        "ocr_pages": ocr_pages,
        "lang": lang,
        "engine": "rapidocr",
        "text_preview": combined[:12000],
    }


def searchable_pdf(data: bytes, lang: str = "en") -> tuple[bytes, dict]:
    src = fitz.open(stream=data, filetype="pdf")
    out = fitz.open()
    dpi = 200
    scale = 72.0 / dpi
    words_embedded = 0

    for page in src:
        pix = page.get_pixmap(dpi=dpi, alpha=False)
        im = Image.open(io.BytesIO(pix.tobytes("png")))
        _, items = _run_ocr_on_pil(im)

        np_page = out.new_page(width=page.rect.width, height=page.rect.height)
        np_page.insert_image(np_page.rect, stream=pix.tobytes("jpeg", jpg_quality=88))

        for item in items:
            box = item["box"]  # [[x0,y0], [x1,y0], [x1,y1], [x0,y1]]
            xs = [p[0] * scale for p in box]
            ys = [p[1] * scale for p in box]
            x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
            box_h = max(6.0, (y1 - y0) * 0.85)
            # render_mode=3 embeds invisible searchable/selectable text right over the scanned image
            np_page.insert_text(
                fitz.Point(x0, y1 - max(1.0, (y1 - y0) * 0.15)),
                item["text"],
                fontsize=box_h,
                render_mode=3,
            )
            words_embedded += len(item["text"].split())

    out_bytes = out.tobytes(garbage=4, deflate=True)
    pages = len(out)
    out.close()
    src.close()
    return out_bytes, {"pages": pages, "words_embedded": words_embedded, "lang": lang}


def extract_tables(data: bytes, output_format: str = "csv") -> tuple[bytes, str, str, dict]:
    tables = office_convert._collect_tables(data)
    if not tables:
        raise HTTPException(status_code=422, detail="No structured tables detected in this PDF.")
    fmt = (output_format or "csv").lower()
    if fmt == "json":
        payload = json.dumps({"tables": tables}, indent=2).encode("utf-8")
        return payload, "tables.json", "application/json", {"tables_found": len(tables), "tables_preview": tables[:8]}
    if fmt == "xlsx":
        wb = openpyxl.Workbook()
        wb.remove(wb.active)
        hf = XlFont(bold=True, color="FFFFFF")
        hfill = PatternFill(start_color="0B7A75", end_color="0B7A75", fill_type="solid")
        for tbl in tables:
            ws = wb.create_sheet(title=f"P{tbl['page']}_T{tbl['table_index']}"[:31])
            for r_i, row in enumerate(tbl["rows"], start=1):
                ws.append(row)
                if r_i == 1:
                    for c_i in range(1, len(row) + 1):
                        ws.cell(1, c_i).font = hf
                        ws.cell(1, c_i).fill = hfill
        buf = io.BytesIO()
        wb.save(buf)
        return (
            buf.getvalue(),
            "tables.xlsx",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            {"tables_found": len(tables), "tables_preview": tables[:8]},
        )

    # Default CSV (or ZIP of CSVs if multiple)
    if len(tables) == 1:
        sbuf = io.StringIO()
        csv.writer(sbuf).writerows(tables[0]["rows"])
        return sbuf.getvalue().encode("utf-8"), "tables.csv", "text/csv", {"tables_found": 1, "tables_preview": tables}
    zbuf = io.BytesIO()
    with zipfile.ZipFile(zbuf, "w", zipfile.ZIP_DEFLATED) as zf:
        for tbl in tables:
            sbuf = io.StringIO()
            csv.writer(sbuf).writerows(tbl["rows"])
            zf.writestr(f"page_{tbl['page']}_table_{tbl['table_index']}.csv", sbuf.getvalue())
    return zbuf.getvalue(), "tables.zip", "application/zip", {"tables_found": len(tables), "tables_preview": tables[:8]}


def batch_process(files: list[tuple[str, bytes]], operation: str, options: dict[str, Any]) -> tuple[bytes, dict]:
    op = (operation or "compress-pdf").lower()
    results: list[dict[str, Any]] = []
    zbuf = io.BytesIO()

    with zipfile.ZipFile(zbuf, "w", zipfile.ZIP_DEFLATED) as zf:
        for idx, (orig_name, raw) in enumerate(files, start=1):
            stem = re.sub(r"\.[^.]+$", "", orig_name) or f"file_{idx}"
            try:
                if op == "compress-pdf":
                    out_b, _ = pdf_optimize.compress_pdf(raw, level=str(options.get("level", "medium")))
                    out_name = f"{stem}_compressed.pdf"
                elif op == "grayscale-pdf":
                    out_b, _ = pdf_optimize.grayscale_pdf(raw, mode=str(options.get("mode", "full")))
                    out_name = f"{stem}_grayscale.pdf"
                elif op == "remove-metadata":
                    out_b, _ = pdf_optimize.remove_metadata(raw)
                    out_name = f"{stem}_clean.pdf"
                elif op == "flatten-pdf":
                    out_b, _ = pdf_optimize.flatten_pdf(raw)
                    out_name = f"{stem}_flattened.pdf"
                elif op == "resize-pdf":
                    out_b, _ = pdf_optimize.resize_pdf(raw, page_size=str(options.get("page_size", "A4")))
                    out_name = f"{stem}_resized.pdf"
                elif op == "optimize-images":
                    out_b, _ = pdf_optimize.optimize_images(raw)
                    out_name = f"{stem}_optimized.pdf"
                elif op == "protect-pdf":
                    out_b, _ = pdf_security.protect_pdf(raw, user_password=str(options.get("password", "")))
                    out_name = f"{stem}_protected.pdf"
                elif op == "pdf-to-text":
                    out_b, _ = office_convert.pdf_to_text(raw)
                    out_name = f"{stem}.txt"
                else:
                    raise HTTPException(status_code=400, detail=f"Unsupported batch operation '{op}'.")

                zf.writestr(f"{idx:02d}_{out_name}", out_b)
                results.append({"file": orig_name, "output": out_name, "status": "ok", "output_bytes": len(out_b)})
            except Exception as exc:
                results.append({"file": orig_name, "status": "error", "error": str(getattr(exc, "detail", exc))})

        zf.writestr("batch_report.json", json.dumps({"operation": op, "results": results}, indent=2))

    ok_count = sum(1 for r in results if r["status"] == "ok")
    return zbuf.getvalue(), {"operation": op, "total": len(files), "succeeded": ok_count, "results": results}


def _extract_document_text(data: bytes, ext: str) -> tuple[str, int, bool]:
    if ext in ("jpg", "jpeg", "png"):
        im = Image.open(io.BytesIO(data))
        txt, _ = _run_ocr_on_pil(im)
        return txt, 1, True
    doc = fitz.open(stream=data, filetype="pdf")
    pages = len(doc)
    parts = [p.get_text("text").strip() for p in doc]
    joined = "\n\n".join(p for p in parts if p)
    used_ocr = False
    if len(joined.strip()) < 40 and pages > 0:
        used_ocr = True
        ocr_parts: list[str] = []
        for p in doc[:10]:
            pix = p.get_pixmap(dpi=160, alpha=False)
            t, _ = _run_ocr_on_pil(Image.open(io.BytesIO(pix.tobytes("png"))))
            if t:
                ocr_parts.append(t)
        joined = "\n\n".join(ocr_parts)
    doc.close()
    return joined.strip(), pages, used_ocr


_STOPWORDS = {
    "the", "and", "for", "that", "with", "this", "from", "are", "was", "were", "have", "has", "had",
    "not", "but", "you", "your", "all", "can", "will", "into", "more", "about", "which", "their", "been",
    "also", "its", "than", "when", "where", "they", "them", "these", "those", "there", "such", "may",
}


def _extractive_summary(text: str, max_sentences: int = 6) -> tuple[str, list[str], list[str]]:
    sentences = [s.strip() for s in re.split(r"(?<=[.!?।])\s+", re.sub(r"\s+", " ", text)) if len(s.strip()) >= 25]
    if not sentences:
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
        bullets = lines[:max_sentences]
        return " ".join(bullets), bullets, []

    words = re.findall(r"[A-Za-z\u0900-\u097F]{3,}", text.lower())
    freq = Counter(w for w in words if w not in _STOPWORDS)
    if not freq:
        chosen = sentences[:max_sentences]
        return " ".join(chosen), chosen, []

    max_f = max(freq.values())
    norm_freq = {w: c / max_f for w, c in freq.items()}
    scored: list[tuple[float, int, str]] = []
    for idx, sent in enumerate(sentences):
        s_words = re.findall(r"[A-Za-z\u0900-\u097F]{3,}", sent.lower())
        if not s_words:
            continue
        score = sum(norm_freq.get(w, 0.0) for w in s_words) / math.sqrt(len(s_words))
        # Slight boost for early topic sentences
        if idx < 3:
            score *= 1.15
        scored.append((score, idx, sent))

    top = sorted(scored, key=lambda x: x[0], reverse=True)[:max_sentences]
    top_ordered = [s for _, _, s in sorted(top, key=lambda x: x[1])]
    keywords = [w for w, _ in freq.most_common(8)]
    return " ".join(top_ordered), top_ordered, keywords


async def summarize_document(data: bytes, ext: str, max_sentences: int = 6, api_key: str = "") -> tuple[bytes, dict]:
    text, pages, used_ocr = _extract_document_text(data, ext)
    if not text:
        raise HTTPException(status_code=422, detail="Could not extract any readable text from this document.")

    word_count = len(text.split())
    reading_minutes = max(1, round(word_count / 200))
    effective_key = (api_key or settings.llm_api_key or "").strip()

    mode = "extractive"
    bullets: list[str] = []
    keywords: list[str] = []
    summary_text = ""

    if effective_key:
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                resp = await client.post(
                    f"{settings.llm_base_url.rstrip('/')}/chat/completions",
                    headers={"Authorization": f"Bearer {effective_key}"},
                    json={
                        "model": settings.llm_model,
                        "messages": [
                            {
                                "role": "system",
                                "content": "Summarize the document concisely in 1 short paragraph followed by up to 6 bullet points.",
                            },
                            {"role": "user", "content": text[:16000]},
                        ],
                        "temperature": 0.2,
                    },
                )
                if resp.status_code == 200:
                    data_json = resp.json()
                    summary_text = data_json["choices"][0]["message"]["content"].strip()
                    mode = "ai"
        except Exception:
            mode = "extractive"

    if not summary_text:
        summary_text, bullets, keywords = _extractive_summary(text, max_sentences=max(2, min(12, int(max_sentences))))

    report = (
        f"# Document Summary ({mode.upper()})\n\n"
        f"- Pages: {pages}\n- Words: {word_count}\n- Est. reading time: {reading_minutes} min\n\n"
        f"## Summary\n\n{summary_text}\n"
    )
    if keywords:
        report += f"\n## Key terms\n\n{', '.join(keywords)}\n"

    return report.encode("utf-8"), {
        "mode": mode,
        "pages": pages,
        "words": word_count,
        "reading_minutes": reading_minutes,
        "used_ocr": used_ocr,
        "summary": summary_text,
        "bullets": bullets,
        "keywords": keywords,
    }


def _script_breakdown(text: str) -> dict[str, int]:
    counts: Counter[str] = Counter()
    for ch in text:
        if ch.isalpha():
            name = unicodedata.name(ch, "")
            script = name.split(" ", 1)[0] if name else "OTHER"
            counts[script] += 1
    return dict(counts.most_common(6))


def detect_language(data: bytes, ext: str) -> tuple[bytes, dict]:
    text, pages, used_ocr = _extract_document_text(data, ext)
    if len(text) < 10:
        raise HTTPException(status_code=422, detail="Not enough readable text to detect language.")

    detected = [{"lang": d.lang, "confidence": round(d.prob, 4)} for d in detect_langs(text[:20000])]
    scripts = _script_breakdown(text[:20000])

    per_page: list[dict[str, Any]] = []
    if ext == "pdf":
        doc = fitz.open(stream=data, filetype="pdf")
        for idx, page in enumerate(doc[:25], start=1):
            ptxt = page.get_text("text").strip()
            if len(ptxt) >= 20:
                top = detect_langs(ptxt[:4000])[0]
                per_page.append({"page": idx, "lang": top.lang, "confidence": round(top.prob, 4)})
        doc.close()

    payload = {
        "pages": pages,
        "used_ocr": used_ocr,
        "primary_language": detected[0]["lang"] if detected else "unknown",
        "candidates": detected,
        "scripts": scripts,
        "per_page": per_page,
        "characters": len(text),
        "words": len(text.split()),
    }
    return json.dumps(payload, indent=2).encode("utf-8"), payload
