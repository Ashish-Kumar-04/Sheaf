import secrets
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SHEAF_", env_file=".env", extra="ignore")

    app_name: str = "Sheaf"
    version: str = "0.2.0"
    storage_dir: Path = Path("./storage/jobs")
    db_path: Path = Path("./storage/sheaf.db")
    static_dir: Path | None = None
    # Privacy: every job directory is deleted after this many seconds, no matter what.
    job_ttl_seconds: int = 30 * 60
    sweep_interval_seconds: int = 60
    max_upload_mb: int = 100
    rate_limit_per_minute: int = 120
    session_ttl_seconds: int = 7 * 24 * 3600
    auth_secret: str = ""
    llm_api_key: str = ""
    llm_base_url: str = "https://api.openai.com/v1"
    llm_model: str = "gpt-4o-mini"
    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:8080"]

    def get_auth_secret(self) -> str:
        if self.auth_secret:
            return self.auth_secret
        secret_file = self.db_path.parent / ".secret"
        secret_file.parent.mkdir(parents=True, exist_ok=True)
        if secret_file.exists():
            val = secret_file.read_text(encoding="utf-8").strip()
            if val:
                return val
        val = secrets.token_hex(32)
        secret_file.write_text(val, encoding="utf-8")
        return val


settings = Settings()
