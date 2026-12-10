"""Server-side Office, Webpage, and PDF format conversion services."""
import base64
import csv
import html as html_lib
import io
import re
import zipfile
from typing import Any

import docx
import pymupdf as fitz
import httpx
import openpyxl
import pdfplumber
import pptx
import pymupdf4llm
import xlrd
from bs4 import BeautifulSoup
from docx.shared import Inches as DocxInches
from fastapi import HTTPException
from openpyxl.styles import Font as XlFont, PatternFill
from pptx.util import Inches as PptxInches

from app.core.security import validate_public_url

EMU_PER_PT = 12700.0


def _html_to_pdf_bytes(html_body: str, width_pt: float = 595.28, height_pt: float = 841.89, margin_pt: float = 44.0) -> tuple[bytes, int]:
    story = fitz.Story(html=html_body)
    mediabox = fitz.Rect(0, 0, width_pt, height_pt)
    where = fitz.Rect(margin_pt, margin_pt, width_pt - margin_pt, height_pt - margin_pt)
    buf = io.BytesIO()
    writer = fitz.DocumentWriter(buf)
    more = True
    pages = 0
    while more:
        dev = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(dev, None)
        writer.end_page()
        pages += 1
        if pages > 500:
            break
    writer.close()
    return buf.getvalue(), pages


def _extract_ole_strings(data: bytes) -> str:
    """Fallback text extraction for legacy .doc/.ppt binary OLE files when LibreOffice is absent."""
    # Extract UTF-16LE and ASCII printable runs cleanly
    utf16_runs = re.findall(rb"(?:[\x20-\x7e\r\n\t]\x00){4,}", data)
    parts: list[str] = []
    for r in utf16_runs:
        try:
            s = r.decode("utf-16le", errors="ignore").strip()
            if s and not s.startswith(("Root Entry", "WordDocument", "Microsoft", "SummaryInformation")):
                parts.append(s)
        except Exception:
            pass
    if not parts:
        ascii_runs = re.findall(rb"[\x20-\x7e\r\n\t]{8,}", data)
        parts = [r.decode("latin-1", errors="ignore").strip() for r in ascii_runs]
    return "\n\n".join(parts[:400]) or "No readable text stream found in legacy binary file."


def word_to_pdf(data: bytes, ext: str) -> tuple[bytes, dict]:
    ext = ext.lower()
    if ext == "doc":
        text = _extract_ole_strings(data)
        paras = "".join(f"<p>{html_lib.escape(line)}</p>" for line in text.splitlines() if line.strip())
        doc_html = f"""
        <html><head><style>
        body {{ font-family: sans-serif; font-size: 11pt; line-height: 1.5; color: #181c24; }}
        p {{ margin: 0 0 8pt 0; }}
        </style></head><body>{paras or '<p>(Empty document)</p>'}</body></html>
        """
        pdf_bytes, pages = _html_to_pdf_bytes(doc_html)
        return pdf_bytes, {"pages": pages, "source_format": "doc"}

    doc = docx.Document(io.BytesIO(data))
    parts: list[str] = []

    # Map embedded image rIds to data URIs
    rels = doc.part.rels
    for para in doc.paragraphs:
        style_name = (para.style.name or "").lower() if para.style else ""
        tag = "p"
        if "heading 1" in style_name or style_name == "title":
            tag = "h1"
        elif "heading 2" in style_name:
            tag = "h2"
        elif "heading 3" in style_name:
            tag = "h3"

        run_html: list[str] = []
        for run in para.runs:
            txt = html_lib.escape(run.text or "")
            if not txt:
                continue
            if run.bold:
                txt = f"<strong>{txt}</strong>"
            if run.italic:
                txt = f"<em>{txt}</em>"
            if run.underline:
                txt = f"<u>{txt}</u>"
            run_html.append(txt)

        # Check for inline images in paragraph XML
        for blip in para._element.xpath(".//*[local-name()='blip']"):
            embed = blip.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed")
            if embed and embed in rels:
                part = rels[embed].target_part
                ct = getattr(part, "content_type", "image/png")
                b64 = base64.b64encode(part.blob).decode("ascii")
                run_html.append(f'<div><img src="data:{ct};base64,{b64}" style="max-width:100%;height:auto;" /></div>')

        content = "".join(run_html).strip()
        if not content:
            content = html_lib.escape(para.text or "")
        if content:
            parts.append(f"<{tag}>{content}</{tag}>")

    for table in doc.tables:
        rows_html: list[str] = []
        for r_idx, row in enumerate(table.rows):
            cell_tag = "th" if r_idx == 0 else "td"
            cells = "".join(f"<{cell_tag}>{html_lib.escape(c.text.strip())}</{cell_tag}>" for c in row.cells)
            rows_html.append(f"<tr>{cells}</tr>")
        if rows_html:
            parts.append(f"<table>{''.join(rows_html)}</table>")

    doc_html = f"""
    <html><head><style>
      body {{ font-family: sans-serif; font-size: 10.5pt; line-height: 1.5; color: #181c24; }}
      h1 {{ font-size: 18pt; margin: 14pt 0 8pt 0; color: #0f172a; }}
      h2 {{ font-size: 14pt; margin: 12pt 0 6pt 0; color: #0f172a; }}
      h3 {{ font-size: 12pt; margin: 10pt 0 4pt 0; color: #0f172a; }}
      p {{ margin: 0 0 7pt 0; }}
      table {{ width: 100%; border-collapse: collapse; margin: 10pt 0; font-size: 9.5pt; }}
      th, td {{ border: 1px solid #cbd5e1; padding: 5pt 7pt; text-align: left; vertical-align: top; }}
      th {{ background: #f1f5f9; font-weight: bold; }}
    </style></head><body>{''.join(parts) or '<p>(Empty document)</p>'}</body></html>
    """
    pdf_bytes, pages = _html_to_pdf_bytes(doc_html)
    return pdf_bytes, {"pages": pages, "source_format": "docx", "paragraphs": len(doc.paragraphs), "tables": len(doc.tables)}


def excel_to_pdf(data: bytes, ext: str, orientation: str = "landscape") -> tuple[bytes, dict]:
    ext = ext.lower()
    sheets_html: list[str] = []
    sheet_count = 0

    if ext == "xls":
        wb = xlrd.open_workbook(file_contents=data)
        sheet_count = wb.nsheets
        for s_idx in range(wb.nsheets):
            sh = wb.sheet_by_index(s_idx)
            rows_html: list[str] = []
            for r in range(min(sh.nrows, 1000)):
                tag = "th" if r == 0 else "td"
                cells = "".join(f"<{tag}>{html_lib.escape(str(sh.cell_value(r, c)))}</{tag}>" for c in range(min(sh.ncols, 40)))
                rows_html.append(f"<tr>{cells}</tr>")
            sheets_html.append(f"<h2>{html_lib.escape(sh.name)}</h2><table>{''.join(rows_html)}</table>")
    else:
        wb = openpyxl.load_workbook(io.BytesIO(data), data_only=True, read_only=True)
        sheet_count = len(wb.sheetnames)
        for name in wb.sheetnames:
            ws = wb[name]
            rows_html = []
            for r_idx, row in enumerate(ws.iter_rows(values_only=True)):
                if r_idx >= 1000:
                    break
                vals = ["" if v is None else str(v) for v in list(row)[:40]]
                if not any(vals):
                    continue
                tag = "th" if len(rows_html) == 0 else "td"
                cells = "".join(f"<{tag}>{html_lib.escape(v)}</{tag}>" for v in vals)
                rows_html.append(f"<tr>{cells}</tr>")
            sheets_html.append(f"<h2>{html_lib.escape(name)}</h2><table>{''.join(rows_html) or '<tr><td>(Empty sheet)</td></tr>'}</table>")
        wb.close()

    w, h = (841.89, 595.28) if orientation == "landscape" else (595.28, 841.89)
    doc_html = f"""
    <html><head><style>
      body {{ font-family: sans-serif; font-size: 9pt; color: #181c24; }}
      h2 {{ font-size: 13pt; margin: 12pt 0 6pt 0; color: #0b7a75; }}
      table {{ width: 100%; border-collapse: collapse; margin-bottom: 14pt; }}
      th, td {{ border: 1px solid #cbd5e1; padding: 4pt 6pt; text-align: left; vertical-align: top; word-break: break-word; }}
      th {{ background: #eef2f6; font-weight: bold; }}
    </style></head><body>{''.join(sheets_html) or '<p>(Empty workbook)</p>'}</body></html>
    """
    pdf_bytes, pages = _html_to_pdf_bytes(doc_html, width_pt=w, height_pt=h, margin_pt=32.0)
    return pdf_bytes, {"pages": pages, "sheets": sheet_count, "source_format": ext}


def ppt_to_pdf(data: bytes, ext: str) -> tuple[bytes, dict]:
    ext = ext.lower()
    if ext == "ppt":
        text = _extract_ole_strings(data)
        paras = "".join(f"<p>{html_lib.escape(line)}</p>" for line in text.splitlines() if line.strip())
        pdf_bytes, pages = _html_to_pdf_bytes(
            f"<html><body style='font-family:sans-serif;font-size:12pt'>{paras}</body></html>",
            width_pt=960.0,
            height_pt=540.0,
        )
        return pdf_bytes, {"pages": pages, "source_format": "ppt"}

    prs = pptx.Presentation(io.BytesIO(data))
    slide_w = float(prs.slide_width or 9144000) / EMU_PER_PT
    slide_h = float(prs.slide_height or 5143500) / EMU_PER_PT

    out = fitz.open()
    for slide in prs.slides:
        page = out.new_page(width=slide_w, height=slide_h)
        for shape in slide.shapes:
            x0 = float(shape.left or 0) / EMU_PER_PT
            y0 = float(shape.top or 0) / EMU_PER_PT
            w = float(shape.width or 0) / EMU_PER_PT
            h = float(shape.height or 0) / EMU_PER_PT
            rect = fitz.Rect(x0, y0, max(x0 + 10, x0 + w), max(y0 + 10, y0 + h))

            # Picture shape
            if shape.shape_type == 13:  # PICTURE
                try:
                    page.insert_image(rect, stream=shape.image.blob)
                except Exception:
                    pass
                continue

            if shape.has_table:
                tbl = shape.table
                rows_html = []
                for r_i, row in enumerate(tbl.rows):
                    tag = "th" if r_i == 0 else "td"
                    cells = "".join(f"<{tag}>{html_lib.escape(c.text.strip())}</{tag}>" for c in row.cells)
                    rows_html.append(f"<tr>{cells}</tr>")
                page.insert_htmlbox(
                    rect,
                    f"<table style='width:100%;border-collapse:collapse;font-family:sans-serif;font-size:10pt'>"
                    + "".join(rows_html)
                    + "</table>",
                )
                continue

            if shape.has_text_frame:
                paragraphs_html = []
                for p in shape.text_frame.paragraphs:
                    txt = html_lib.escape(p.text or "").strip()
                    if not txt:
                        continue
                    is_title = shape.is_placeholder and shape.placeholder_format.idx == 0
                    fsize = "22pt" if is_title else "13pt"
                    weight = "bold" if is_title else "normal"
                    paragraphs_html.append(
                        f"<p style='margin:0 0 6pt 0;font-size:{fsize};font-weight:{weight};font-family:sans-serif;color:#181c24'>{txt}</p>"
                    )
                if paragraphs_html:
                    page.insert_htmlbox(rect, "".join(paragraphs_html))

    out_bytes = out.tobytes(garbage=3, deflate=True)
    slides = len(out)
    out.close()
    return out_bytes, {"pages": slides, "slides": slides, "source_format": "pptx"}


async def webpage_to_pdf(raw_url: str) -> tuple[bytes, dict]:
    target = validate_public_url(raw_url)
    async with httpx.AsyncClient(timeout=15.0, follow_redirects=False, headers={"User-Agent": "SheafDocConverter/1.0"}) as client:
        current = target
        for _ in range(5):
            validate_public_url(current)
            resp = await client.get(current)
            if resp.is_redirect and resp.headers.get("location"):
                current = str(resp.next_request.url) if resp.next_request else resp.headers["location"]
                continue
            break
        if resp.status_code >= 400:
            raise HTTPException(status_code=400, detail=f"Remote page returned HTTP {resp.status_code}.")
        html_raw = resp.text[:2_000_000]

    soup = BeautifulSoup(html_raw, "html.parser")
    for tag in soup(["script", "style", "noscript", "iframe", "svg"]):
        tag.decompose()
    title = soup.title.string.strip() if soup.title and soup.title.string else current
    main = soup.find("main") or soup.find("article") or soup.body or soup
    body_html = str(main)
    doc_html = f"""
    <html><head><style>
      body {{ font-family: sans-serif; font-size: 10.5pt; line-height: 1.55; color: #181c24; }}
      h1, h2, h3 {{ color: #0f172a; margin: 12pt 0 6pt 0; }}
      p {{ margin: 0 0 8pt 0; }}
      pre, code {{ background: #f1f5f9; padding: 2pt 4pt; font-family: monospace; font-size: 9pt; }}
      table {{ width: 100%; border-collapse: collapse; margin: 10pt 0; }}
      th, td {{ border: 1px solid #cbd5e1; padding: 4pt 6pt; text-align: left; }}
      .sheaf-source {{ font-size: 8.5pt; color: #64748b; border-bottom: 1px solid #e2e8f0; padding-bottom: 6pt; margin-bottom: 12pt; }}
    </style></head><body>
      <div class="sheaf-source"><strong>{html_lib.escape(title)}</strong><br/>{html_lib.escape(current)}</div>
      {body_html}
    </body></html>
    """
    pdf_bytes, pages = _html_to_pdf_bytes(doc_html)
    return pdf_bytes, {"pages": pages, "url": current, "title": title}


def pdf_to_word(data: bytes) -> tuple[bytes, dict]:
    doc = fitz.open(stream=data, filetype="pdf")
    word_doc = docx.Document()
    total_paragraphs = 0
    total_tables = 0

    for p_idx, page in enumerate(doc):
        if p_idx > 0:
            word_doc.add_page_break()

        # Extract tables on page first via PyMuPDF find_tables
        table_bboxes: list[fitz.Rect] = []
        try:
            tabs = page.find_tables()
            for tab in tabs.tables:
                table_bboxes.append(fitz.Rect(tab.bbox))
                rows = tab.extract()
                if rows and len(rows) > 0 and len(rows[0]) > 0:
                    w_tbl = word_doc.add_table(rows=len(rows), cols=len(rows[0]))
                    w_tbl.style = "Table Grid"
                    for r_i, row in enumerate(rows):
                        for c_i, val in enumerate(row):
                            w_tbl.cell(r_i, c_i).text = (val or "").strip()
                    total_tables += 1
        except Exception:
            pass

        # Extract text blocks outside tables
        blocks = page.get_text("dict").get("blocks", [])
        for blk in blocks:
            if blk.get("type") == 0:
                brect = fitz.Rect(blk["bbox"])
                if any(brect.intersects(tb) for tb in table_bboxes):
                    continue
                lines_txt: list[str] = []
                max_size = 0.0
                for ln in blk.get("lines", []):
                    spans = ln.get("spans", [])
                    line_str = "".join(sp.get("text", "") for sp in spans).strip()
                    for sp in spans:
                        max_size = max(max_size, float(sp.get("size", 11.0)))
                    if line_str:
                        lines_txt.append(line_str)
                para_text = " ".join(lines_txt).strip()
                if not para_text:
                    continue
                if max_size >= 18:
                    word_doc.add_heading(para_text, level=1)
                elif max_size >= 14:
                    word_doc.add_heading(para_text, level=2)
                else:
                    word_doc.add_paragraph(para_text)
                total_paragraphs += 1
            elif blk.get("type") == 1 and blk.get("image"):
                try:
                    img_stream = io.BytesIO(blk["image"])
                    word_doc.add_picture(img_stream, width=DocxInches(4.5))
                except Exception:
                    pass

    buf = io.BytesIO()
    word_doc.save(buf)
    pages = len(doc)
    doc.close()
    return buf.getvalue(), {"pages": pages, "paragraphs": total_paragraphs, "tables": total_tables}


def _collect_tables(data: bytes) -> list[dict[str, Any]]:
    tables_out: list[dict[str, Any]] = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for p_idx, page in enumerate(pdf.pages, start=1):
            extracted = page.extract_tables() or []
            for t_idx, raw_rows in enumerate(extracted, start=1):
                cleaned = [[("" if c is None else str(c).strip()) for c in row] for row in raw_rows if any(row)]
                if cleaned:
                    tables_out.append({"page": p_idx, "table_index": t_idx, "rows": cleaned})
    if not tables_out:
        doc = fitz.open(stream=data, filetype="pdf")
        for p_idx, page in enumerate(doc, start=1):
            try:
                for t_idx, tab in enumerate(page.find_tables().tables, start=1):
                    rows = [[("" if c is None else str(c).strip()) for c in r] for r in tab.extract()]
                    if rows:
                        tables_out.append({"page": p_idx, "table_index": t_idx, "rows": rows})
            except Exception:
                continue
        doc.close()
    return tables_out


def pdf_to_excel(data: bytes) -> tuple[bytes, dict]:
    tables = _collect_tables(data)
    wb = openpyxl.Workbook()
    header_font = XlFont(bold=True, color="FFFFFF")
    header_fill = PatternFill(start_color="0B7A75", end_color="0B7A75", fill_type="solid")

    if tables:
        wb.remove(wb.active)
        for idx, tbl in enumerate(tables, start=1):
            ws = wb.create_sheet(title=f"P{tbl['page']}_Table{tbl['table_index']}"[:31])
            for r_i, row in enumerate(tbl["rows"], start=1):
                ws.append(row)
                if r_i == 1:
                    for c_i in range(1, len(row) + 1):
                        cell = ws.cell(row=1, column=c_i)
                        cell.font = header_font
                        cell.fill = header_fill
            for col in ws.columns:
                max_len = max((len(str(c.value or "")) for c in col), default=8)
                ws.column_dimensions[col[0].column_letter].width = min(48, max(10, max_len + 3))
    else:
        # Fallback: place extracted text lines per page
        ws = wb.active
        ws.title = "Extracted_Text"
        ws.append(["Page", "Line"])
        ws.cell(1, 1).font = header_font
        ws.cell(1, 1).fill = header_fill
        ws.cell(1, 2).font = header_font
        ws.cell(1, 2).fill = header_fill
        doc = fitz.open(stream=data, filetype="pdf")
        for p_idx, page in enumerate(doc, start=1):
            for ln in page.get_text("text").splitlines():
                if ln.strip():
                    ws.append([p_idx, ln.strip()])
        doc.close()
        ws.column_dimensions["A"].width = 8
        ws.column_dimensions["B"].width = 80

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue(), {"tables_found": len(tables), "sheets": len(wb.sheetnames)}


def pdf_to_ppt(data: bytes) -> tuple[bytes, dict]:
    doc = fitz.open(stream=data, filetype="pdf")
    prs = pptx.Presentation()
    prs.slide_width = PptxInches(13.333)
    prs.slide_height = PptxInches(7.5)
    blank_layout = prs.slide_layouts[6]

    for page in doc:
        slide = prs.slides.add_slide(blank_layout)
        pix = page.get_pixmap(dpi=150, alpha=False)
        img_stream = io.BytesIO(pix.tobytes("png"))
        # Fit page image centered inside 13.333 x 7.5 slide
        aspect = pix.width / max(1, pix.height)
        slide_aspect = 13.333 / 7.5
        if aspect >= slide_aspect:
            w = PptxInches(13.333)
            h = PptxInches(13.333 / aspect)
            left = PptxInches(0)
            top = PptxInches((7.5 - 13.333 / aspect) / 2.0)
        else:
            h = PptxInches(7.5)
            w = PptxInches(7.5 * aspect)
            top = PptxInches(0)
            left = PptxInches((13.333 - 7.5 * aspect) / 2.0)
        slide.shapes.add_picture(img_stream, left, top, width=w, height=h)
        txt = page.get_text("text").strip()
        if txt:
            slide.notes_slide.notes_text_frame.text = txt[:4000]

    buf = io.BytesIO()
    prs.save(buf)
    pages = len(doc)
    doc.close()
    return buf.getvalue(), {"pages": pages, "slides": pages}


def pdf_to_text(data: bytes, include_page_headers: bool = True) -> tuple[bytes, dict]:
    doc = fitz.open(stream=data, filetype="pdf")
    chunks: list[str] = []
    for p_idx, page in enumerate(doc, start=1):
        txt = page.get_text("text").strip()
        if include_page_headers:
            chunks.append(f"--- Page {p_idx} ---\n{txt}")
        else:
            chunks.append(txt)
    full_text = "\n\n".join(chunks).strip()
    pages = len(doc)
    doc.close()
    return full_text.encode("utf-8"), {
        "pages": pages,
        "characters": len(full_text),
        "words": len(full_text.split()),
        "text_preview": full_text[:12000],
    }


def pdf_to_html(data: bytes) -> tuple[bytes, dict]:
    doc = fitz.open(stream=data, filetype="pdf")
    pages_html: list[str] = []
    for p_idx, page in enumerate(doc, start=1):
        inner = page.get_text("html")
        pages_html.append(f'<section class="sheaf-page" data-page="{p_idx}">{inner}</section>')
    pages = len(doc)
    doc.close()
    full_html = (
        "<!doctype html><html><head><meta charset='utf-8'><title>Exported PDF</title>"
        "<style>body{font-family:sans-serif;background:#f8fafc;padding:24px;} "
        ".sheaf-page{background:#fff;margin:0 auto 24px auto;padding:24px;border:1px solid #e2e8f0;max-width:900px;overflow:auto;}</style>"
        "</head><body>"
        + "".join(pages_html)
        + "</body></html>"
    )
    return full_html.encode("utf-8"), {"pages": pages, "html_preview": full_html[:12000]}


def pdf_to_markdown(data: bytes) -> tuple[bytes, dict]:
    doc = fitz.open(stream=data, filetype="pdf")
    pages = len(doc)
    try:
        md_text = pymupdf4llm.to_markdown(doc)
    except Exception:
        md_parts = [f"## Page {i + 1}\n\n{page.get_text('text').strip()}" for i, page in enumerate(doc)]
        md_text = "\n\n".join(md_parts)
    doc.close()
    return md_text.encode("utf-8"), {
        "pages": pages,
        "characters": len(md_text),
        "markdown_preview": md_text[:12000],
    }


def pdf_to_csv(data: bytes) -> tuple[bytes, str, str, dict]:
    tables = _collect_tables(data)
    if not tables:
        raise HTTPException(status_code=422, detail="No structured tables detected in this PDF.")
    if len(tables) == 1:
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerows(tables[0]["rows"])
        return (
            buf.getvalue().encode("utf-8"),
            "tables.csv",
            "text/csv",
            {"tables_found": 1, "tables_preview": tables[:5]},
        )
    # Multiple tables: package cleanly into a ZIP of CSVs
    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for tbl in tables:
            cbuf = io.StringIO()
            csv.writer(cbuf).writerows(tbl["rows"])
            zf.writestr(f"page_{tbl['page']}_table_{tbl['table_index']}.csv", cbuf.getvalue())
    return (
        zip_buf.getvalue(),
        "tables.zip",
        "application/zip",
        {"tables_found": len(tables), "tables_preview": tables[:5]},
    )
