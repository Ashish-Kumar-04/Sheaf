from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import _mount_spa, app


def test_health():
    with TestClient(app) as client:
        r = client.get("/api/v1/health")
        assert r.status_code == 200
        body = r.json()
        assert body["status"] == "ok" and body["job_ttl_seconds"] > 0


def test_spa_static_mount(tmp_path):
    static = tmp_path / "static"
    assets = static / "assets"
    assets.mkdir(parents=True)
    (static / "index.html").write_text("<html><body>Sheaf SPA</body></html>", encoding="utf-8")
    (assets / "app.js").write_text("console.log('ok');", encoding="utf-8")

    spa_app = FastAPI()
    _mount_spa(spa_app, static)
    with TestClient(spa_app) as client:
        r_root = client.get("/")
        assert r_root.status_code == 200 and "Sheaf SPA" in r_root.text
        r_route = client.get("/developer")
        assert r_route.status_code == 200 and "Sheaf SPA" in r_route.text
        r_asset = client.get("/assets/app.js")
        assert r_asset.status_code == 200 and "console.log" in r_asset.text
        r_api_404 = client.get("/api/v1/does-not-exist")
        assert r_api_404.status_code == 404
