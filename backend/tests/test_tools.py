import io
import json
import zipfile

import docx
import pymupdf as fitz
import openpyxl
import pptx
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.core.config import settings
from app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "storage_dir", tmp_path / "jobs")
    monkeypatch.setattr(settings, "db_path", tmp_path / "sheaf.db")
    monkeypatch.setattr(settings, "rate_limit_per_minute", 1000)
    with TestClient(app) as c:
        yield c


def _make_sample_pdf(text: str = "Hello Sheaf! Contact alice@example.com for details.", with_table: bool = False) -> bytes:
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((50, 70), "Sample Document Title", fontsize=20, color=(0.1, 0.4, 0.7))
    page.insert_text((50, 110), text, fontsize=12)
    if with_table:
        # Draw a clean 3x3 grid table so pdfplumber/find_tables reliably extracts it
        x0, y0, cw, ch = 50, 160, 140, 28
        headers = ["Item", "Qty", "Price"]
        rows = [["Apples", "4", "$8"], ["Oranges", "2", "$5"]]
        all_rows = [headers] + rows
        for r_i, row in enumerate(all_rows):
            for c_i, val in enumerate(row):
                rect = fitz.Rect(x0 + c_i * cw, y0 + r_i * ch, x0 + (c_i + 1) * cw, y0 + (r_i + 1) * ch)
                page.draw_rect(rect, color=(0, 0, 0), width=1)
                page.insert_text((rect.x0 + 6, rect.y0 + 18), val, fontsize=11)
    # Add a small embedded image
    im = Image.new("RGB", (80, 60), color=(220, 60, 40))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    page.insert_image(fitz.Rect(50, 300, 130, 360), stream=buf.getvalue())
    page.add_text_annot((200, 100), "Review note")
    doc.set_metadata({"title": "Secret Title", "author": "Alice"})
    out = doc.tobytes()
    doc.close()
    return out


def _make_sample_png(text: str = "SHEAF OCR 2026") -> bytes:
    im = Image.new("RGB", (480, 120), color=(255, 255, 255))
    draw = ImageDraw.Draw(im)
    draw.text((24, 42), text, fill=(0, 0, 0))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()


def _make_sample_docx() -> bytes:
    d = docx.Document()
    d.add_heading("Project Brief", level=1)
    d.add_paragraph("This is a sample Word document for Sheaf.")
    tbl = d.add_table(rows=2, cols=2)
    tbl.cell(0, 0).text = "Key"
    tbl.cell(0, 1).text = "Value"
    tbl.cell(1, 0).text = "Status"
    tbl.cell(1, 1).text = "Ready"
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _make_sample_xlsx() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Budget"
    ws.append(["Category", "Amount"])
    ws.append(["Compute", 120])
    ws.append(["Storage", 45])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _make_sample_pptx() -> bytes:
    prs = pptx.Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text = "Sheaf Deck"
    slide.placeholders[1].text = "Automated presentation conversion"
    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()


def _run_and_download(client: TestClient, tool_id: str, files: list[tuple[str, bytes, str]], options: dict | None = None):
    multipart = [("files", (name, data, mime)) for name, data, mime in files]
    data_form = {"options": json.dumps(options or {})}
    resp = client.post(f"/api/v1/jobs/{tool_id}", files=multipart, data=data_form)
    assert resp.status_code == 200, f"{tool_id} failed: {resp.text}"
    body = resp.json()
    dl = client.get(body["download_url"])
    assert dl.status_code == 200
    # Second download must return 404 because delete-on-download wiped the job directory
    dl2 = client.get(body["download_url"])
    assert dl2.status_code == 404
    return body, dl.content


def test_capabilities(client):
    r = client.get("/api/v1/tools/capabilities")
    assert r.status_code == 200
    assert "compress-pdf" in r.json()["server_tools"]


def test_optimize_tools(client):
    pdf = _make_sample_pdf()
    for tool_id, opts in [
        ("compress-pdf", {"level": "high"}),
        ("resize-pdf", {"page_size": "Letter", "orientation": "portrait"}),
        ("repair-pdf", {}),
        ("flatten-pdf", {}),
        ("remove-metadata", {}),
        ("optimize-images", {"max_dim": 600, "quality": 60}),
        ("grayscale-pdf", {"mode": "full", "dpi": 120}),
        ("pdf-to-pdfa", {}),
    ]:
        body, out = _run_and_download(client, tool_id, [("sample.pdf", pdf, "application/pdf")], opts)
        assert out.startswith(b"%PDF-")
        if tool_id == "remove-metadata":
            assert body["preview"]["after"] == {}
            assert "author" in body["preview"]["before"]


def test_office_roundtrips(client):
    pdf_with_tbl = _make_sample_pdf(with_table=True)

    _, pdf_from_doc = _run_and_download(client, "word-to-pdf", [("brief.docx", _make_sample_docx(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")])
    assert pdf_from_doc.startswith(b"%PDF-")

    _, pdf_from_xls = _run_and_download(client, "excel-to-pdf", [("budget.xlsx", _make_sample_xlsx(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")])
    assert pdf_from_xls.startswith(b"%PDF-")

    _, pdf_from_ppt = _run_and_download(client, "ppt-to-pdf", [("deck.pptx", _make_sample_pptx(), "application/vnd.openxmlformats-officedocument.presentationml.presentation")])
    assert pdf_from_ppt.startswith(b"%PDF-")

    _, docx_bytes = _run_and_download(client, "pdf-to-word", [("sample.pdf", pdf_with_tbl, "application/pdf")])
    assert docx_bytes.startswith(b"PK\x03\x04")

    _, xlsx_bytes = _run_and_download(client, "pdf-to-excel", [("sample.pdf", pdf_with_tbl, "application/pdf")])
    assert xlsx_bytes.startswith(b"PK\x03\x04")

    _, pptx_bytes = _run_and_download(client, "pdf-to-ppt", [("sample.pdf", pdf_with_tbl, "application/pdf")])
    assert pptx_bytes.startswith(b"PK\x03\x04")

    _, txt_bytes = _run_and_download(client, "pdf-to-text", [("sample.pdf", pdf_with_tbl, "application/pdf")])
    assert b"Sample Document Title" in txt_bytes

    _, html_bytes = _run_and_download(client, "pdf-to-html", [("sample.pdf", pdf_with_tbl, "application/pdf")])
    assert b"Sample Document Title" in html_bytes

    _, md_bytes = _run_and_download(client, "pdf-to-markdown", [("sample.pdf", pdf_with_tbl, "application/pdf")])
    assert b"Sample Document Title" in md_bytes

    body, csv_bytes = _run_and_download(client, "pdf-to-csv", [("sample.pdf", pdf_with_tbl, "application/pdf")])
    assert body["preview"]["tables_found"] >= 1
    assert b"Apples" in csv_bytes


def test_security_tools(client):
    pdf = _make_sample_pdf("Confidential SSN 123-45-6789 and alice@example.com")

    _, protected = _run_and_download(client, "protect-pdf", [("doc.pdf", pdf, "application/pdf")], {"password": "secret123"})
    assert protected.startswith(b"%PDF-")

    # Wrong password rejected cleanly
    bad = client.post(
        "/api/v1/jobs/unlock-pdf",
        files=[("files", ("locked.pdf", protected, "application/pdf"))],
        data={"options": json.dumps({"password": "wrong"})},
    )
    assert bad.status_code == 400

    _, unlocked = _run_and_download(client, "unlock-pdf", [("locked.pdf", protected, "application/pdf")], {"password": "secret123"})
    doc = fitz.open(stream=unlocked, filetype="pdf")
    assert not doc.needs_pass
    doc.close()

    body, redacted = _run_and_download(
        client,
        "redact-pdf",
        [("doc.pdf", pdf, "application/pdf")],
        {"terms": ["Confidential"], "patterns": ["email", "ssn"]},
    )
    assert body["preview"]["redactions_applied"] >= 3
    rdoc = fitz.open(stream=redacted, filetype="pdf")
    rtext = rdoc[0].get_text("text")
    rdoc.close()
    assert "alice@example.com" not in rtext
    assert "123-45-6789" not in rtext

    _, cleaned = _run_and_download(client, "remove-watermark", [("doc.pdf", pdf, "application/pdf")], {"text_query": "Sample"})
    assert cleaned.startswith(b"%PDF-")


def test_smart_tools(client):
    pdf = _make_sample_pdf("Sheaf analyzes English documents reliably and extracts structured tables.", with_table=True)
    png = _make_sample_png("HELLO 2026")

    body_ocr, _ = _run_and_download(client, "image-to-text", [("scan.png", png, "image/png")])
    assert "engine" in body_ocr["preview"]

    _, ocr_pdf_out = _run_and_download(client, "ocr-pdf", [("doc.pdf", pdf, "application/pdf")])
    assert b"Sheaf analyzes" in ocr_pdf_out

    _, searchable = _run_and_download(client, "searchable-pdf", [("doc.pdf", pdf, "application/pdf")])
    assert searchable.startswith(b"%PDF-")

    body_tbl, xlsx_tbl = _run_and_download(client, "extract-tables", [("doc.pdf", pdf, "application/pdf")], {"format": "xlsx"})
    assert body_tbl["preview"]["tables_found"] >= 1
    assert xlsx_tbl.startswith(b"PK\x03\x04")

    body_sum, _ = _run_and_download(client, "summarize", [("doc.pdf", pdf, "application/pdf")])
    assert body_sum["preview"]["mode"] == "extractive"
    assert body_sum["preview"]["words"] > 5

    body_lang, _ = _run_and_download(client, "detect-language", [("doc.pdf", pdf, "application/pdf")])
    assert body_lang["preview"]["primary_language"] == "en"

    body_batch, zip_bytes = _run_and_download(
        client,
        "batch-process",
        [("a.pdf", pdf, "application/pdf"), ("b.pdf", pdf, "application/pdf")],
        {"operation": "remove-metadata"},
    )
    assert body_batch["preview"]["succeeded"] == 2
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        assert "batch_report.json" in zf.namelist()
