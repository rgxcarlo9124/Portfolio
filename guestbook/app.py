"""Guestbook web application built with Flask and SQLite.

Runs locally with:
    python app.py

Runs on Render with:
    gunicorn app:app
"""

from __future__ import annotations

import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from flask import (
    Flask,
    jsonify,
    redirect,
    render_template,
    request,
    url_for,
)

# ---------------------------------------------------------------------------
# Configuration & Constants
# ---------------------------------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
DATABASE_PATH = Path(os.environ.get("DATABASE_PATH", BASE_DIR / "guestbook.db"))

MIN_NAME_LENGTH = 1
MAX_NAME_LENGTH = 50
MIN_MESSAGE_LENGTH = 3
MAX_MESSAGE_LENGTH = 500
MAX_VISIBLE_MESSAGES = 200

# Control characters except tab/newline for sanitization
_NAME_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")
_MSG_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_EXCESS_NEWLINES_RE = re.compile(r"\n{3,}")

app = Flask(
    __name__,
    template_folder=str(BASE_DIR / "templates"),
    static_folder=str(BASE_DIR / "static"),
)
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024  # 16 KB request body limit


# ---------------------------------------------------------------------------
# Database Layer (SQLite with parameterized queries)
# ---------------------------------------------------------------------------

@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    """Yield a SQLite connection configured with Row factory and busy timeout."""
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DATABASE_PATH, timeout=10.0)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA busy_timeout = 5000;")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Create the messages table automatically on startup if it does not exist."""
    with get_db() as conn:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                message TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )


def fetch_messages(
    order: str = "desc", limit: int = MAX_VISIBLE_MESSAGES
) -> tuple[list[dict[str, Any]], int]:
    """Return guestbook messages and the total count using parameterized SQL."""
    direction = "ASC" if order.lower() == "asc" else "DESC"
    safe_limit = max(1, min(int(limit), MAX_VISIBLE_MESSAGES))

    with get_db() as conn:
        total_row = conn.execute("SELECT COUNT(*) AS count FROM messages").fetchone()
        total = int(total_row["count"]) if total_row else 0

        rows = conn.execute(
            f"""
            SELECT id, name, message, created_at
            FROM messages
            ORDER BY id {direction}
            LIMIT ?
            """,
            (safe_limit,),
        ).fetchall()

    messages = [
        {
            "id": int(row["id"]),
            "name": row["name"],
            "message": row["message"],
            "created_at": row["created_at"],
        }
        for row in rows
    ]
    return messages, total


def insert_message(name: str, message: str) -> dict[str, Any]:
    """Insert a validated message using a parameterized query."""
    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with get_db() as conn:
        cursor = conn.execute(
            """
            INSERT INTO messages (name, message, created_at)
            VALUES (?, ?, ?)
            """,
            (name, message, created_at),
        )
        new_id = int(cursor.lastrowid)

    return {
        "id": new_id,
        "name": name,
        "message": message,
        "created_at": created_at,
    }


# ---------------------------------------------------------------------------
# Input Validation & Sanitization
# ---------------------------------------------------------------------------

def validate_entry(raw_name: Any, raw_message: Any) -> tuple[str, str, dict[str, str]]:
    """Validate and normalize guestbook input fields.

    Returns (cleaned_name, cleaned_message, errors_dict).
    """
    errors: dict[str, str] = {}

    if not isinstance(raw_name, str):
        name = ""
        errors["name"] = "Please enter your name as text."
    else:
        name = _NAME_CONTROL_RE.sub(" ", raw_name).strip()
        name = re.sub(r"\s{2,}", " ", name)
        if len(name) < MIN_NAME_LENGTH:
            errors["name"] = "Please enter your name."
        elif len(name) > MAX_NAME_LENGTH:
            errors["name"] = f"Name must be {MAX_NAME_LENGTH} characters or fewer."

    if not isinstance(raw_message, str):
        message = ""
        errors["message"] = "Please enter a message as text."
    else:
        normalized = raw_message.replace("\r\n", "\n").replace("\r", "\n")
        cleaned = _MSG_CONTROL_RE.sub("", normalized)
        cleaned = _EXCESS_NEWLINES_RE.sub("\n\n", cleaned).strip()
        message = cleaned
        if len(message) < MIN_MESSAGE_LENGTH:
            errors["message"] = (
                f"Message must be at least {MIN_MESSAGE_LENGTH} characters long."
            )
        elif len(message) > MAX_MESSAGE_LENGTH:
            errors["message"] = (
                f"Message must be {MAX_MESSAGE_LENGTH} characters or fewer."
            )

    return name, message, errors


# ---------------------------------------------------------------------------
# Security Headers
# ---------------------------------------------------------------------------

@app.after_request
def add_security_headers(response):
    """Apply baseline security headers to every response."""
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "style-src 'self' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com; "
        "script-src 'self'; "
        "img-src 'self' data:; "
        "connect-src 'self'; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "frame-ancestors 'none'"
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


# ---------------------------------------------------------------------------
# Error Handlers
# ---------------------------------------------------------------------------

@app.errorhandler(413)
def handle_payload_too_large(_error):
    if request.path.startswith("/api/"):
        return jsonify({"errors": {"message": "Request payload is too large."}}), 413
    messages, total = fetch_messages()
    return (
        render_template(
            "index.html",
            messages=messages,
            total=total,
            errors={"message": "Request payload is too large."},
            form_name="",
            form_message="",
            min_name=MIN_NAME_LENGTH,
            max_name=MAX_NAME_LENGTH,
            min_message=MIN_MESSAGE_LENGTH,
            max_message=MAX_MESSAGE_LENGTH,
        ),
        413,
    )


@app.errorhandler(404)
def handle_not_found(_error):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Not found."}), 404
    return redirect(url_for("index"))


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.route("/", methods=["GET"])
def index():
    """Render the guestbook page with initial server-side messages."""
    sort_order = request.args.get("sort", "desc")
    messages, total = fetch_messages(order=sort_order)
    return render_template(
        "index.html",
        messages=messages,
        total=total,
        sort_order="asc" if sort_order.lower() == "asc" else "desc",
        errors={},
        form_name="",
        form_message="",
        min_name=MIN_NAME_LENGTH,
        max_name=MAX_NAME_LENGTH,
        min_message=MIN_MESSAGE_LENGTH,
        max_message=MAX_MESSAGE_LENGTH,
    )


@app.route("/messages", methods=["POST"])
def create_message_form():
    """Handle standard HTML form submission (works even with JavaScript disabled)."""
    raw_name = request.form.get("name", "")
    raw_message = request.form.get("message", "")
    name, message, errors = validate_entry(raw_name, raw_message)

    if errors:
        messages, total = fetch_messages()
        return (
            render_template(
                "index.html",
                messages=messages,
                total=total,
                sort_order="desc",
                errors=errors,
                form_name=raw_name[: MAX_NAME_LENGTH + 20],
                form_message=raw_message[: MAX_MESSAGE_LENGTH + 50],
                min_name=MIN_NAME_LENGTH,
                max_name=MAX_NAME_LENGTH,
                min_message=MIN_MESSAGE_LENGTH,
                max_message=MAX_MESSAGE_LENGTH,
            ),
            400,
        )

    insert_message(name, message)
    return redirect(url_for("index"))


@app.route("/api/messages", methods=["GET"])
def api_list_messages():
    """Return guestbook messages as JSON."""
    sort_order = request.args.get("sort", "desc")
    messages, total = fetch_messages(order=sort_order)
    return jsonify({"messages": messages, "total": total})


@app.route("/api/messages", methods=["POST"])
def api_create_message():
    """Validate and save a new guestbook entry via JSON API."""
    if request.is_json:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"errors": {"message": "Invalid JSON body."}}), 400
        raw_name = payload.get("name", "")
        raw_message = payload.get("message", "")
    else:
        raw_name = request.form.get("name", "")
        raw_message = request.form.get("message", "")

    name, message, errors = validate_entry(raw_name, raw_message)
    if errors:
        return jsonify({"errors": errors}), 400

    entry = insert_message(name, message)
    _, total = fetch_messages()
    return jsonify({"entry": entry, "total": total}), 201


@app.route("/health", methods=["GET"])
def health():
    """Lightweight health check endpoint for Render."""
    return jsonify({"status": "ok"})


# Automatically create the database table whenever the module is imported
# (required so `gunicorn app:app` initializes SQLite on startup).
init_db()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host="127.0.0.1", port=port, debug=debug)
