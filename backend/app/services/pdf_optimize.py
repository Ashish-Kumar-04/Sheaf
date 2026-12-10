"""Server-side PDF optimization services."""
import io
import pymupdf as fitz
import pikepdf
from PIL import Image, ImageCms

PAPER_SIZES_PT: dict[str, tuple[float, float]] = {
    "A4": (595.28, 841.89),
    "A3": (841.89, 1190.55),
    "A5": (419.53, 595.28),
    "Letter": (612.0, 792.0),
    "Legal": (612.0, 1008.0),
}


def _recompress_doc_images(doc: fitz.Document, max_dim: int, quality: int) -> int:
    seen: set[int] = set()
    optimized = 0
    for page in doc:
        for img_info in page.get_images(full=True):
            xref = img_info[0]
            if xref in seen:
                continue
            seen.add(xref)
            try:
                extracted = doc.extract_image(xref)
                raw = extracted.get("image")
                if not raw:
                    continue
                im = Image.open(io.BytesIO(raw))
                if im.mode in ("RGBA", "LA", "P"):
                    im = im.convert("RGB")
                elif im.mode not in ("RGB", "L"):
                    im = im.convert("RGB")
                w, h = im.size
                if max(w, h) > max_dim:
                    scale = max_dim / float(max(w, h))
                    im = im.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                im.save(buf, format="JPEG", quality=quality, optimize=True)
                new_bytes = buf.getvalue()
                if len(new_bytes) < len(raw):
                    page.replace_image(xref, stream=new_bytes)
                    optimized += 1
            except Exception:
                continue
    return optimized


def compress_pdf(data: bytes, level: str = "medium") -> tuple[bytes, dict]:
    level = (level or "medium").lower()
    if level not in ("low", "medium", "high"):
        level = "medium"

    doc = fitz.open(stream=data, filetype="pdf")
    pages = len(doc)
    images_optimized = 0
    if level == "medium":
        images_optimized = _recompress_doc_images(doc, max_dim=1600, quality=75)
    elif level == "high":
        images_optimized = _recompress_doc_images(doc, max_dim=1100, quality=52)

    out_bytes = doc.tobytes(
        garbage=3 if level == "low" else 4,
        deflate=True,
        clean=level != "low",
    )
    doc.close()

    if len(out_bytes) > len(data):
        out_bytes = data

    saved_pct = round((1.0 - len(out_bytes) / max(1, len(data))) * 100.0, 1)
    return out_bytes, {
        "level": level,
        "pages": pages,
        "original_bytes": len(data),
        "compressed_bytes": len(out_bytes),
        "saved_percent": max(0.0, saved_pct),
        "images_optimized": images_optimized,
    }


def optimize_images(data: bytes, max_dim: int = 1400, quality: int = 72) -> tuple[bytes, dict]:
    max_dim = max(300, min(4000, int(max_dim)))
    quality = max(25, min(95, int(quality)))
    doc = fitz.open(stream=data, filetype="pdf")
    pages = len(doc)
    optimized = _recompress_doc_images(doc, max_dim=max_dim, quality=quality)
    out_bytes = doc.tobytes(garbage=4, deflate=True)
    doc.close()
    if len(out_bytes) > len(data):
        out_bytes = data
    saved_pct = round((1.0 - len(out_bytes) / max(1, len(data))) * 100.0, 1)
    return out_bytes, {
        "pages": pages,
        "images_optimized": optimized,
        "original_bytes": len(data),
        "optimized_bytes": len(out_bytes),
        "saved_percent": max(0.0, saved_pct),
    }


def resize_pdf(
    data: bytes,
    page_size: str = "A4",
    orientation: str = "auto",
    custom_width_mm: float | None = None,
    custom_height_mm: float | None = None,
) -> tuple[bytes, dict]:
    if page_size == "Custom" and custom_width_mm and custom_height_mm:
        base_w = max(72.0, min(5000.0, float(custom_width_mm) * 72.0 / 25.4))
        base_h = max(72.0, min(5000.0, float(custom_height_mm) * 72.0 / 25.4))
    else:
        base_w, base_h = PAPER_SIZES_PT.get(page_size, PAPER_SIZES_PT["A4"])

    src = fitz.open(stream=data, filetype="pdf")
    out = fitz.open()
    for page in src:
        src_landscape = page.rect.width > page.rect.height
        if orientation == "landscape":
            w, h = max(base_w, base_h), min(base_w, base_h)
        elif orientation == "portrait":
            w, h = min(base_w, base_h), max(base_w, base_h)
        else:
            w, h = (max(base_w, base_h), min(base_w, base_h)) if src_landscape else (min(base_w, base_h), max(base_w, base_h))
        np = out.new_page(width=w, height=h)
        np.show_pdf_page(np.rect, src, page.number, keep_proportion=True)
    out_bytes = out.tobytes(garbage=3, deflate=True)
    pages = len(out)
    out.close()
    src.close()
    return out_bytes, {"pages": pages, "page_size": page_size, "orientation": orientation}


def repair_pdf(data: bytes) -> tuple[bytes, dict]:
    method = "pymupdf"
    try:
        doc = fitz.open(stream=data, filetype="pdf")
        pages = len(doc)
        out_bytes = doc.tobytes(garbage=4, deflate=True, clean=True)
        doc.close()
        return out_bytes, {"pages": pages, "method": method, "status": "repaired"}
    except Exception:
        method = "pikepdf"
        with pikepdf.open(io.BytesIO(data), suppress_warnings=True) as pdf:
            buf = io.BytesIO()
            pdf.save(buf)
            pages = len(pdf.pages)
            return buf.getvalue(), {"pages": pages, "method": method, "status": "repaired"}


def flatten_pdf(data: bytes) -> tuple[bytes, dict]:
    doc = fitz.open(stream=data, filetype="pdf")
    annot_count = 0
    widget_count = 0
    for page in doc:
        annot_count += sum(1 for _ in page.annots())
        widget_count += sum(1 for _ in page.widgets())
    if hasattr(doc, "bake"):
        doc.bake(annots=True, widgets=True)
    out_bytes = doc.tobytes(garbage=3, deflate=True)
    pages = len(doc)
    doc.close()
    return out_bytes, {
        "pages": pages,
        "annotations_flattened": annot_count,
        "form_fields_flattened": widget_count,
    }


def remove_metadata(data: bytes) -> tuple[bytes, dict]:
    doc = fitz.open(stream=data, filetype="pdf")
    structural = {"format", "encryption"}
    before = {k: v for k, v in (doc.metadata or {}).items() if v and k not in structural}
    doc.set_metadata({})
    try:
        doc.del_xml_metadata()
    except Exception:
        pass
    intermediate = doc.tobytes(garbage=4, deflate=True)
    pages = len(doc)
    doc.close()

    with pikepdf.open(io.BytesIO(intermediate)) as pdf:
        if "/Metadata" in pdf.Root:
            del pdf.Root["/Metadata"]
        if "/Info" in pdf.trailer:
            del pdf.trailer["/Info"]
        buf = io.BytesIO()
        pdf.save(buf)
        out_bytes = buf.getvalue()

    check = fitz.open(stream=out_bytes, filetype="pdf")
    after = {k: v for k, v in (check.metadata or {}).items() if v and k not in structural}
    check.close()
    return out_bytes, {
        "pages": pages,
        "removed_fields": sorted(before.keys()),
        "before": before,
        "after": after,
    }


def grayscale_pdf(data: bytes, mode: str = "full", dpi: int = 160) -> tuple[bytes, dict]:
    dpi = max(96, min(300, int(dpi)))
    doc = fitz.open(stream=data, filetype="pdf")
    pages = len(doc)
    if mode == "images_only":
        seen: set[int] = set()
        converted = 0
        for page in doc:
            for img_info in page.get_images(full=True):
                xref = img_info[0]
                if xref in seen:
                    continue
                seen.add(xref)
                try:
                    raw = doc.extract_image(xref).get("image")
                    if not raw:
                        continue
                    im = Image.open(io.BytesIO(raw)).convert("L")
                    buf = io.BytesIO()
                    im.save(buf, format="JPEG", quality=85, optimize=True)
                    page.replace_image(xref, stream=buf.getvalue())
                    converted += 1
                except Exception:
                    continue
        out_bytes = doc.tobytes(garbage=4, deflate=True)
        doc.close()
        return out_bytes, {"pages": pages, "mode": "images_only", "images_converted": converted}

    out = fitz.open()
    for page in doc:
        pix = page.get_pixmap(colorspace=fitz.csGRAY, dpi=dpi, alpha=False)
        np = out.new_page(width=page.rect.width, height=page.rect.height)
        np.insert_image(np.rect, stream=pix.tobytes("jpeg", jpg_quality=88))
    out_bytes = out.tobytes(garbage=4, deflate=True)
    out.close()
    doc.close()
    return out_bytes, {"pages": pages, "mode": "full", "dpi": dpi}


def pdf_to_pdfa(data: bytes) -> tuple[bytes, dict]:
    warnings: list[str] = []
    js_removed = 0
    unembedded_fonts: list[str] = []

    doc = fitz.open(stream=data, filetype="pdf")
    for page in doc:
        for font in page.get_fonts(full=True):
            # font tuple: (xref, ext, type, basefont, name, encoding, ...)
            font_ext = font[1]
            font_name = font[3]
            if font_ext == "n/a" and font_name not in unembedded_fonts:
                unembedded_fonts.append(font_name)
    pages = len(doc)
    doc.close()

    with pikepdf.open(io.BytesIO(data)) as pdf:
        if "/OpenAction" in pdf.Root:
            oa = pdf.Root["/OpenAction"]
            if isinstance(oa, pikepdf.Dictionary) and str(oa.get("/S", "")) == "/JavaScript":
                del pdf.Root["/OpenAction"]
                js_removed += 1
        if "/Names" in pdf.Root and isinstance(pdf.Root["/Names"], pikepdf.Dictionary):
            names = pdf.Root["/Names"]
            if "/JavaScript" in names:
                del names["/JavaScript"]
                js_removed += 1

        # Add sRGB ICC OutputIntent
        output_intent_added = False
        try:
            srgb_profile = ImageCms.createProfile("sRGB")
            icc_bytes = ImageCms.ImageCmsProfile(srgb_profile).tobytes()
            icc_stream = pikepdf.Stream(pdf, icc_bytes)
            icc_stream["/N"] = 3
            oi = pikepdf.Dictionary(
                {
                    "/Type": pikepdf.Name("/OutputIntent"),
                    "/S": pikepdf.Name("/GTS_PDFA1"),
                    "/OutputConditionIdentifier": "sRGB IEC61966-2.1",
                    "/RegistryName": "http://www.color.org",
                    "/DestOutputProfile": icc_stream,
                }
            )
            pdf.Root["/OutputIntents"] = pikepdf.Array([oi])
            output_intent_added = True
        except Exception:
            warnings.append("Could not attach sRGB ICC OutputIntent.")

        with pdf.open_metadata(set_pikepdf_as_editor=False) as meta:
            meta["pdfaid:part"] = "2"
            meta["pdfaid:conformance"] = "B"

        buf = io.BytesIO()
        pdf.save(buf, linearize=True)
        out_bytes = buf.getvalue()

    if unembedded_fonts:
        warnings.append(
            f"{len(unembedded_fonts)} font(s) are not embedded in the source file ({', '.join(unembedded_fonts[:5])}); full archival compliance requires embedding them."
        )

    return out_bytes, {
        "pages": pages,
        "conformance": "PDF/A-2b (best-effort)",
        "output_intent_added": output_intent_added,
        "javascript_removed": js_removed,
        "unembedded_fonts": unembedded_fonts,
        "warnings": warnings,
        "valid_best_effort": len(unembedded_fonts) == 0,
    }
