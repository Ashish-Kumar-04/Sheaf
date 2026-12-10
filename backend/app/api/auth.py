"""Optional user accounts and metadata-only processing history endpoints."""
import re
import sqlite3

from fastapi import APIRouter, Cookie, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field

router = APIRouter(tags=["auth"])
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
COOKIE_NAME = "sheaf_session"


class RegisterIn(BaseModel):
    email: str
    name: str = ""
    password: str = Field(min_length=8, max_length=128)


class LoginIn(BaseModel):
    email: str
    password: str = Field(min_length=1, max_length=128)


class HistoryIn(BaseModel):
    tool_id: str
    input_names: list[str] = []
    output_name: str
    output_size: int = 0
    status: str = "completed"
    summary: str = ""


def _is_https(request: Request) -> bool:
    proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
    return proto == "https" or request.url.scheme == "https"


def _extract_token(authorization: str | None, cookie_token: str | None) -> str | None:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization.split(" ", 1)[1].strip()
    return cookie_token


def get_optional_user(
    request: Request,
    authorization: str | None = None,
    cookie_token: str | None = None,
) -> dict | None:
    token = _extract_token(authorization, cookie_token)
    return request.app.state.auth.get_user_by_token(token)


@router.post("/auth/register")
def register(
    payload: RegisterIn,
    request: Request,
    response: Response,
):
    email = payload.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    auth = request.app.state.auth
    try:
        user = auth.create_user(email=email, name=payload.name, password=payload.password)
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    token = auth.create_session(user["id"])
    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite="lax", secure=_is_https(request), max_age=auth.session_ttl)
    return {"user": user, "token": token}


@router.post("/auth/login")
def login(payload: LoginIn, request: Request, response: Response):
    auth = request.app.state.auth
    user = auth.authenticate(payload.email, payload.password)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    token = auth.create_session(user["id"])
    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite="lax", secure=_is_https(request), max_age=auth.session_ttl)
    return {"user": user, "token": token}


@router.post("/auth/logout")
def logout(
    request: Request,
    response: Response,
    authorization: str | None = Header(default=None),
    sheaf_session: str | None = Cookie(default=None),
):
    token = _extract_token(authorization, sheaf_session)
    request.app.state.auth.delete_session(token)
    response.delete_cookie(COOKIE_NAME)
    return {"ok": True}


@router.get("/auth/session")
def session_info(
    request: Request,
    authorization: str | None = Header(default=None),
    sheaf_session: str | None = Cookie(default=None),
):
    user = get_optional_user(request, authorization, sheaf_session)
    return {"user": user}


@router.get("/auth/me")
def me(
    request: Request,
    authorization: str | None = Header(default=None),
    sheaf_session: str | None = Cookie(default=None),
):
    user = get_optional_user(request, authorization, sheaf_session)
    if not user:
        raise HTTPException(status_code=401, detail="Not signed in.")
    return {"user": user}


@router.delete("/auth/me")
def delete_me(
    request: Request,
    response: Response,
    authorization: str | None = Header(default=None),
    sheaf_session: str | None = Cookie(default=None),
):
    user = get_optional_user(request, authorization, sheaf_session)
    if not user:
        raise HTTPException(status_code=401, detail="Not signed in.")
    request.app.state.auth.delete_user(user["id"])
    response.delete_cookie(COOKIE_NAME)
    return {"deleted": True}


@router.get("/history")
def list_history(
    request: Request,
    authorization: str | None = Header(default=None),
    sheaf_session: str | None = Cookie(default=None),
):
    user = get_optional_user(request, authorization, sheaf_session)
    if not user:
        raise HTTPException(status_code=401, detail="Sign in to view processing history.")
    items = request.app.state.auth.list_history(user["id"])
    return {"items": items}


@router.post("/history")
def add_history(
    payload: HistoryIn,
    request: Request,
    authorization: str | None = Header(default=None),
    sheaf_session: str | None = Cookie(default=None),
):
    user = get_optional_user(request, authorization, sheaf_session)
    if not user:
        raise HTTPException(status_code=401, detail="Sign in to save processing history.")
    item = request.app.state.auth.add_history(
        user_id=user["id"],
        tool_id=payload.tool_id,
        input_names=payload.input_names,
        output_name=payload.output_name,
        output_size=payload.output_size,
        status=payload.status,
        summary=payload.summary,
    )
    return {"item": item}


@router.delete("/history/{item_id}")
def delete_history_item(
    item_id: str,
    request: Request,
    authorization: str | None = Header(default=None),
    sheaf_session: str | None = Cookie(default=None),
):
    user = get_optional_user(request, authorization, sheaf_session)
    if not user:
        raise HTTPException(status_code=401, detail="Not signed in.")
    deleted = request.app.state.auth.delete_history_item(user["id"], item_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="History item not found.")
    return {"deleted": True}


@router.delete("/history")
def clear_history(
    request: Request,
    authorization: str | None = Header(default=None),
    sheaf_session: str | None = Cookie(default=None),
):
    user = get_optional_user(request, authorization, sheaf_session)
    if not user:
        raise HTTPException(status_code=401, detail="Not signed in.")
    count = request.app.state.auth.clear_history(user["id"])
    return {"cleared": count}
