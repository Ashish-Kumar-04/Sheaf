# Sheaf: all-in-one document workspace

Full-stack document platform with 55 browser-side and server-side PDF, Office, image, security, OCR, and smart tools, plus optional accounts and metadata-only history.

## Run locally
```bash
# backend
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate | Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
pytest
uvicorn app.main:app --reload   # http://localhost:8000/api/v1/health

# frontend (second terminal)
cd frontend && npm install && npm run dev   # http://localhost:5173
```

## Run with Docker
```bash
docker compose up --build    # http://localhost:8080
```
See `docs/ARCHITECTURE.md` for design and environment variables.
