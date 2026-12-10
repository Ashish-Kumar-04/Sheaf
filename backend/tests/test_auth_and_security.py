import json
import pymupdf as fitz
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "storage_dir", tmp_path / "jobs")
    monkeypatch.setattr(settings, "db_path", tmp_path / "sheaf.db")
    monkeypatch.setattr(settings, "max_upload_mb", 1)
    monkeypatch.setattr(settings, "rate_limit_per_minute", 1000)
    with TestClient(app) as c:
        yield c


def _tiny_pdf() -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Auth test PDF")
    b = doc.tobytes()
    doc.close()
    return b


def test_magic_byte_validation_rejects_spoofed_pdf(client):
    r = client.post(
        "/api/v1/jobs/compress-pdf",
        files=[("files", ("fake.pdf", b"#!/bin/sh\nrm -rf /", "application/pdf"))],
        data={"options": "{}"},
    )
    assert r.status_code == 415


def test_upload_size_limit_enforced(client):
    oversized = b"%PDF-1.7\n" + (b"0" * (1024 * 1024 + 512))
    r = client.post(
        "/api/v1/jobs/compress-pdf",
        files=[("files", ("big.pdf", oversized, "application/pdf"))],
        data={"options": "{}"},
    )
    assert r.status_code == 413


def test_ssrf_blocks_localhost_webpage_to_pdf(client):
    r = client.post(
        "/api/v1/jobs/webpage-to-pdf",
        data={"options": json.dumps({"url": "http://127.0.0.1:8000/api/v1/health"})},
    )
    assert r.status_code == 400


def test_optional_accounts_and_history_lifecycle(client):
    # Logged out session returns null user
    s0 = client.get("/api/v1/auth/session")
    assert s0.status_code == 200 and s0.json()["user"] is None

    # Register
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": "user@sheaf.local", "name": "Test User", "password": "strongpassword123"},
    )
    assert reg.status_code == 200
    token = reg.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Run a tool while signed in -> metadata logged in history
    res = client.post(
        "/api/v1/jobs/remove-metadata",
        files=[("files", ("private.pdf", _tiny_pdf(), "application/pdf"))],
        data={"options": "{}"},
        headers=headers,
    )
    assert res.status_code == 200

    # Also log a browser-side tool event
    h_add = client.post(
        "/api/v1/history",
        json={"tool_id": "merge-pdf", "input_names": ["a.pdf", "b.pdf"], "output_name": "merged.pdf", "output_size": 2048},
        headers=headers,
    )
    assert h_add.status_code == 200

    hist = client.get("/api/v1/history", headers=headers)
    assert hist.status_code == 200
    items = hist.json()["items"]
    assert len(items) == 2
    assert items[0]["tool_id"] == "merge-pdf"

    # Delete one item and clear
    d1 = client.delete(f"/api/v1/history/{items[0]['id']}", headers=headers)
    assert d1.status_code == 200
    clr = client.delete("/api/v1/history", headers=headers)
    assert clr.status_code == 200 and clr.json()["cleared"] == 1

    # Logout invalidates session
    client.post("/api/v1/auth/logout", headers=headers)
    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 401
