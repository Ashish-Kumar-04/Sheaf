"""Server-side PDF security services (protect, unlock, true redaction, watermark cleanup)."""
import io
import re
import pymupdf as fitz
import pikepdf
from fastapi import HTTPException

BUILTIN_PATTERNS: dict[str, re.Pattern[str]] = {
    "email": re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    "phone": re.compile(r"(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b"),
    "ssn": re.compile(r"\b\d{3}-\d{2}-\d{4}\b"),
    "card": re.compile(r"\b(?:\d[ -]*?){13,16}\b"),
}


def protect_pdf(
    data: bytes,
    user_password: str,
    owner_password: str | None = None,
    allow_print: bool = True,
    allow_copy: bool = False,
) -> tuple[bytes, dict]:
    if not user_password:
        raise HTTPException(status_code=400, detail="Password is required to protect a PDF.")
    owner = owner_password or user_password
    perms = pikepdf.Permissions(
        print_lowres=allow_print,
        print_highres=allow_print,
        extract=allow_copy,
        accessibility=True,
        modify_annotation=False,
        modify_assembly=False,
        modify_form=False,
        modify_other=False,
    )
    with pikepdf.open(io.BytesIO(data)) as pdf:
        pages = len(pdf.pages)
        buf = io.BytesIO()
        pdf.save(
            buf,
            encryption=pikepdf.Encryption(user=user_password, owner=owner, R=6, allow=perms),
        )
        return buf.getvalue(), {
            "pages": pages,
            "encryption": "AES-256",
            "allow_print": allow_print,
            "allow_copy": allow_copy,
        }


def unlock_pdf(data: bytes, password: str) -> tuple[bytes, dict]:
    try:
        with pikepdf.open(io.BytesIO(data), password=password or "") as pdf:
            pages = len(pdf.pages)
            buf = io.BytesIO()
            pdf.save(buf)
            return buf.getvalue(), {"pages": pages, "unlocked": True}
    except pikepdf.PasswordError:
        raise HTTPException(status_code=400, detail="Incorrect password for this PDF.")


def redact_pdf(
    data: bytes,
    terms: list[str] | None = None,
    patterns: list[str] | None = None,
    boxes: list[dict] | None = None,
    fill_color: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> tuple[bytes, dict]:
    terms = [t.strip() for t in (terms or []) if t and t.strip()]
    patterns = [p.strip().lower() for p in (patterns or []) if p and p.strip()]
    boxes = boxes or []

    if not terms and not patterns and not boxes:
        raise HTTPException(status_code=400, detail="Provide at least one search term, pattern, or redaction area.")

    doc = fitz.open(stream=data, filetype="pdf")
    total_redactions = 0
    per_page: dict[int, int] = {}

    for page in doc:
        page_count = 0
        # 1. Literal search terms
        for term in terms:
            for rect in page.search_for(term):
                page.add_redact_annot(rect, fill=fill_color)
                page_count += 1

        # 2. Built-in regex patterns
        if patterns:
            page_text = page.get_text("text")
            matched_strings: set[str] = set()
            for pname in patterns:
                rx = BUILTIN_PATTERNS.get(pname)
                if rx:
                    for m in rx.finditer(page_text):
                        s = m.group(0).strip()
                        if s:
                            matched_strings.add(s)
            for s in matched_strings:
                for rect in page.search_for(s):
                    page.add_redact_annot(rect, fill=fill_color)
                    page_count += 1

        # 3. Normalized visual boxes: {page: 1-based, x, y, w, h in 0..1}
        for b in boxes:
            if int(b.get("page", 0)) == page.number + 1:
                pr = page.rect
                x0 = pr.x0 + float(b["x"]) * pr.width
                y0 = pr.y0 + float(b["y"]) * pr.height
                x1 = x0 + float(b["w"]) * pr.width
                y1 = y0 + float(b["h"]) * pr.height
                page.add_redact_annot(fitz.Rect(x0, y0, x1, y1), fill=fill_color)
                page_count += 1

        if page_count > 0:
            page.apply_redactions()
            per_page[page.number + 1] = page_count
            total_redactions += page_count

    out_bytes = doc.tobytes(garbage=4, deflate=True)
    pages = len(doc)
    doc.close()
    return out_bytes, {
        "pages": pages,
        "redactions_applied": total_redactions,
        "per_page": per_page,
    }


def remove_watermark(
    data: bytes,
    text_query: str = "",
    remove_annotations: bool = True,
) -> tuple[bytes, dict]:
    doc = fitz.open(stream=data, filetype="pdf")
    removed_annots = 0
    removed_text_hits = 0
    query = (text_query or "").strip()

    for page in doc:
        if remove_annotations:
            annots = list(page.annots() or [])
            for annot in annots:
                subtype = annot.type[1] if annot.type else ""
                info_text = (annot.info.get("content") or "") + " " + (annot.info.get("subject") or "")
                if subtype in ("Watermark", "Stamp") or (query and query.lower() in info_text.lower()):
                    page.delete_annot(annot)
                    removed_annots += 1

        if query:
            hits = page.search_for(query)
            if hits:
                for rect in hits:
                    # Redact text without painting a black box so underlying document background stays clean
                    page.add_redact_annot(rect, fill=None)
                    removed_text_hits += 1
                page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE)

    intermediate = doc.tobytes(garbage=4, deflate=True)
    pages = len(doc)
    doc.close()

    # Also clean Watermark OCProperties / Form XObjects named Watermark via pikepdf
    removed_xobjects = 0
    with pikepdf.open(io.BytesIO(intermediate)) as pdf:
        for page in pdf.pages:
            res = page.get("/Resources")
            if isinstance(res, pikepdf.Dictionary) and "/XObject" in res:
                xobjs = res["/XObject"]
                if isinstance(xobjs, pikepdf.Dictionary):
                    for key in list(xobjs.keys()):
                        obj = xobjs[key]
                        subtype2 = str(obj.get("/Subtype2", "")) if isinstance(obj, pikepdf.Stream) else ""
                        if "watermark" in str(key).lower() or subtype2 == "/Watermark":
                            del xobjs[key]
                            removed_xobjects += 1
        buf = io.BytesIO()
        pdf.save(buf)
        out_bytes = buf.getvalue()

    return out_bytes, {
        "pages": pages,
        "annotations_removed": removed_annots,
        "text_watermarks_removed": removed_text_hits,
        "xobjects_removed": removed_xobjects,
    }
