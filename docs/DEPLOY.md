# Deploying Sheaf Online

Sheaf includes a unified production `Dockerfile` that bundles the built React frontend (`frontend/dist`) and the FastAPI backend into a single container, plus `render.yaml`, `railway.toml`, `fly.toml`, and `docker-compose.yml`.

> Note: Uploaded job files live in ephemeral storage (`/tmp/sheaf/jobs`) and are deleted immediately on download or after `SHEAF_JOB_TTL_SECONDS` (default 30 minutes).

---

## Option 1: Render All-in-One (Free Tier, No Credit Card Required)
1. Push this folder to a **private** (or public) GitHub repository:
   ```powershell
   cd c:\Users\Kumar\Downloads\sheaf
   git remote add origin https://github.com/Ashish-kumar-04/sheaf.git
   git push -u origin main
   ```
2. Open [dashboard.render.com](https://dashboard.render.com) → **New +** → **Blueprint** (or **Web Service**).
3. Connect your GitHub account (you can grant access to only your private `sheaf` repo) and select the repository.
4. Render reads `render.yaml` automatically (`runtime: docker`, `plan: free`, `healthCheckPath: /api/v1/health`, auto-generated `SHEAF_AUTH_SECRET`) and deploys both the frontend and backend to a single `https://<your-app>.onrender.com` URL.
5. *(Optional)* Add `SHEAF_LLM_API_KEY` in Render **Environment** to enable external LLM summaries (without it, the built-in local extractive summarizer runs automatically).

---

## Option 2: Railway (Docker via GitHub)
1. Open [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub repo**.
2. Railway detects `railway.toml` and `Dockerfile` automatically and gives you a live HTTPS URL.
3. *(Optional)* Attach a Railway Volume at `/app/data` to persist optional SQLite accounts/history across redeploys.

---

## Option 3: Fly.io (CLI)
```powershell
powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"
cd c:\Users\Kumar\Downloads\sheaf
fly auth login
fly launch --no-deploy
fly deploy
```

---

## Option 4: Self-Host with Docker / Docker Compose
Single container:
```bash
docker build -t sheaf .
docker run -d -p 8000:8000 --name sheaf sheaf
# Open http://localhost:8000
```

Two-container stack (`nginx` + `api` with `tmpfs` job storage):
```bash
docker compose up --build -d
# Open http://localhost:8080
```
