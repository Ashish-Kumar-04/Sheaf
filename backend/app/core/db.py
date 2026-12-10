"""Optional accounts and metadata-only processing history (SQLite)."""
import hashlib
import hmac
import json
import secrets
import sqlite3
import time
import uuid
from pathlib import Path


def _hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 310_000)
    return f"{salt.hex()}:{dk.hex()}"


def _verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, dk_hex = stored.split(":", 1)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(dk_hex)
    except ValueError:
        return False
    actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 310_000)
    return hmac.compare_digest(actual, expected)


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class AuthStore:
    def __init__(self, db_path: Path, session_ttl_seconds: int = 7 * 24 * 3600):
        self.db_path = Path(db_path).resolve()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.session_ttl = session_ttl_seconds
        self._init_schema()

    def _conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _init_schema(self) -> None:
        with self._conn() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    email TEXT UNIQUE NOT NULL,
                    name TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    expires_at REAL NOT NULL,
                    created_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS history (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    tool_id TEXT NOT NULL,
                    input_names TEXT NOT NULL,
                    output_name TEXT NOT NULL,
                    output_size INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    created_at REAL NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_history_user_time ON history(user_id, created_at DESC);
                """
            )

    def create_user(self, email: str, name: str, password: str) -> dict:
        norm_email = email.strip().lower()
        user_id = uuid.uuid4().hex
        now = time.time()
        pw_hash = _hash_password(password)
        with self._conn() as conn:
            conn.execute(
                "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
                (user_id, norm_email, name.strip() or norm_email.split("@")[0], pw_hash, now),
            )
        return {"id": user_id, "email": norm_email, "name": name.strip() or norm_email.split("@")[0], "created_at": now}

    def authenticate(self, email: str, password: str) -> dict | None:
        norm_email = email.strip().lower()
        with self._conn() as conn:
            row = conn.execute("SELECT id, email, name, password_hash, created_at FROM users WHERE email = ?", (norm_email,)).fetchone()
        if not row or not _verify_password(password, row["password_hash"]):
            return None
        return {"id": row["id"], "email": row["email"], "name": row["name"], "created_at": row["created_at"]}

    def create_session(self, user_id: str) -> str:
        token = secrets.token_urlsafe(32)
        now = time.time()
        with self._conn() as conn:
            conn.execute(
                "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
                (_hash_token(token), user_id, now + self.session_ttl, now),
            )
        return token

    def get_user_by_token(self, token: str | None) -> dict | None:
        if not token:
            return None
        now = time.time()
        with self._conn() as conn:
            row = conn.execute(
                """
                SELECT u.id, u.email, u.name, u.created_at, s.expires_at
                FROM sessions s JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ?
                """,
                (_hash_token(token),),
            ).fetchone()
            if not row:
                return None
            if row["expires_at"] < now:
                conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_hash_token(token),))
                return None
        return {"id": row["id"], "email": row["email"], "name": row["name"], "created_at": row["created_at"]}

    def delete_session(self, token: str | None) -> None:
        if not token:
            return
        with self._conn() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_hash_token(token),))

    def delete_user(self, user_id: str) -> None:
        with self._conn() as conn:
            conn.execute("DELETE FROM users WHERE id = ?", (user_id,))

    def add_history(
        self,
        user_id: str,
        tool_id: str,
        input_names: list[str],
        output_name: str,
        output_size: int,
        status: str = "completed",
        summary: str = "",
    ) -> dict:
        item_id = uuid.uuid4().hex
        now = time.time()
        # Keep metadata only; truncate long names/summaries safely.
        clean_inputs = [Path(n).name[:120] for n in input_names[:20]]
        clean_out = Path(output_name).name[:120]
        clean_summary = (summary or "")[:300]
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO history (id, user_id, tool_id, input_names, output_name, output_size, status, summary, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (item_id, user_id, tool_id, json.dumps(clean_inputs), clean_out, int(output_size), status, clean_summary, now),
            )
        return {
            "id": item_id,
            "tool_id": tool_id,
            "input_names": clean_inputs,
            "output_name": clean_out,
            "output_size": int(output_size),
            "status": status,
            "summary": clean_summary,
            "created_at": now,
        }

    def list_history(self, user_id: str, limit: int = 50) -> list[dict]:
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT id, tool_id, input_names, output_name, output_size, status, summary, created_at FROM history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
                (user_id, limit),
            ).fetchall()
        return [
            {
                "id": r["id"],
                "tool_id": r["tool_id"],
                "input_names": json.loads(r["input_names"]),
                "output_name": r["output_name"],
                "output_size": r["output_size"],
                "status": r["status"],
                "summary": r["summary"],
                "created_at": r["created_at"],
            }
            for r in rows
        ]

    def delete_history_item(self, user_id: str, item_id: str) -> bool:
        with self._conn() as conn:
            cur = conn.execute("DELETE FROM history WHERE id = ? AND user_id = ?", (item_id, user_id))
            return cur.rowcount > 0

    def clear_history(self, user_id: str) -> int:
        with self._conn() as conn:
            cur = conn.execute("DELETE FROM history WHERE user_id = ?", (user_id,))
            return cur.rowcount
