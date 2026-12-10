# Deploying Sheaf Online

Sheaf includes a unified production `Dockerfile` that bundles the built React frontend (`frontend/dist`) and the FastAPI backend into a single container, plus `railway.toml`, `fly.toml`, and `docker-compose.yml`.

> Note: Uploaded job files live in ephemeral storage (`/tmp/sheaf/jobs`) and are deleted immediately on download or after `SHEAF_JOB_TTL_SECONDS` (default 30 minutes).

---

## Option 1: Deploy on Railway (Fastest via GitHub)
1. Push this folder to a GitHub repository:
   ```bash
   git init
   git add .
   git commit -m "Initial Sheaf deployment"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
2. Open [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub repo** and select your repo.
3. Railway detects `railway.toml` and `Dockerfile` automatically, builds the image, checks `/api/v1/health`, and gives you a live HTTPS URL.
4. *(Optional)* To persist optional user accounts/history across redeploys, attach a Railway Volume mounted at `/app/data` (and set `RAILWAY_RUN_UID=0` in Railway Variables if needed for volume write permissions).
5. *(Optional)* Set `SHEAF_LLM_API_KEY` in Railway Variables to enable AI-powered summaries (otherwise the built-in extractive summarizer runs).

---

## Option 2: Deploy on Fly.io (CLI)
1. Install `flyctl` and sign in:
   ```bash
   # Windows PowerShell:
   powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"
   fly auth login
   ```
2. Update `app = "sheaf-docs"` in `fly.toml` to a globally unique app name (or let `fly launch` choose one):
   ```bash
   fly launch --no-deploy
   fly deploy
   ```
3. *(Optional)* Create a 1 GB persistent volume for optional accounts/history:
   ```bash
   fly volumes create sheaf_data --size 1 --region sin
   ```
   and add `[mounts]` (`source = "sheaf_data"`, `destination = "/app/data"`) to `fly.toml`.

---

## Option 3: Self-Host with Docker / Docker Compose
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
