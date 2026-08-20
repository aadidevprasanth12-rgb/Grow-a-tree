#!/usr/bin/env python3
"""
Grow a Tree - game server.

Zero-dependency backend built on the Python standard library:
  * Serves the static frontend (HTML/CSS/JS).
  * Provides account auth (register / login / logout / me).
  * Persists cloud saves in SQLite.
  * Computes offline earnings server-side so rewards can't be trivially spoofed.

Run:  python server.py [port]
"""

import hashlib
import json
import os
import secrets
import sqlite3
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# Cloud platforms (Render, Fly, Railway...) inject $PORT and need 0.0.0.0;
# locally we stay on 127.0.0.1. The database can live on a persistent disk:
# set DB_PATH (e.g. /data/growatree.db on Render's mounted disk) so saves
# survive deploys.
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get("PORT", "8000"))
HOST = os.environ.get("HOST", "0.0.0.0" if os.environ.get("RENDER") or os.environ.get("RENDER_SERVICE_ID") else "127.0.0.1")
DB_PATH = os.environ.get("DB_PATH") or os.path.join(BASE_DIR, "growatree.db")

SESSION_DAYS = 30
OFFLINE_CAP_SECONDS = 8 * 60 * 60       # max offline time rewarded
IDLE_INCOME_PER_MIN = 0.20              # flat cash rate earned while away
OFFLINE_GROWTH_CAP_SECONDS = 24 * 60 * 60
PBKDF2_ITERATIONS = 200_000
MAX_STATE_BYTES = 300_000

_db_lock = threading.Lock()


def db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def init_db():
    with _db_lock, db() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                pass_hash TEXT NOT NULL,
                created_at INTEGER NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                expires_at INTEGER NOT NULL
            )
            """
        )
        # migrate the legacy single-save table to per-slot saves
        cols = {r[1] for r in conn.execute("PRAGMA table_info(saves)").fetchall()}
        if cols and "slot" not in cols:
            conn.execute("ALTER TABLE saves RENAME TO saves_legacy")
            conn.execute(
                """
                CREATE TABLE saves (
                    user_id INTEGER NOT NULL,
                    slot INTEGER NOT NULL DEFAULT 0,
                    state TEXT NOT NULL,
                    updated_at INTEGER NOT NULL,
                    last_seen INTEGER NOT NULL,
                    PRIMARY KEY (user_id, slot)
                )
                """
            )
            conn.execute(
                "INSERT INTO saves (user_id, slot, state, updated_at, last_seen) "
                "SELECT user_id, 0, state, updated_at, last_seen FROM saves_legacy"
            )
            conn.execute("DROP TABLE saves_legacy")
        else:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS saves (
                    user_id INTEGER NOT NULL,
                    slot INTEGER NOT NULL DEFAULT 0,
                    state TEXT NOT NULL,
                    updated_at INTEGER NOT NULL,
                    last_seen INTEGER NOT NULL,
                    PRIMARY KEY (user_id, slot)
                )
                """
            )


def hash_password(password):
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), PBKDF2_ITERATIONS
    ).hex()
    return f"{salt}${digest}"


def verify_password(password, stored):
    try:
        salt, digest = stored.split("$", 1)
    except ValueError:
        return False
    check = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), PBKDF2_ITERATIONS
    ).hex()
    return secrets.compare_digest(check, digest)


def new_session(conn, user_id):
    token = secrets.token_hex(32)
    now = int(time.time())
    conn.execute(
        "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)",
        (token, user_id, now, now + SESSION_DAYS * 86400),
    )
    return token


def auth_user(conn, token):
    if not token:
        return None
    row = conn.execute(
        "SELECT user_id, expires_at FROM sessions WHERE token=?", (token,)
    ).fetchone()
    if not row:
        return None
    if row["expires_at"] < int(time.time()):
        conn.execute("DELETE FROM sessions WHERE token=?", (token,))
        return None
    return row["user_id"]


# ---------------------------------------------------------------------------
# Offline progress (server-authoritative)
# ---------------------------------------------------------------------------

def apply_offline(state, last_seen):
    """Return (new_state, offline_summary) after rewarding capped offline time."""
    now = int(time.time())
    elapsed = max(0, now - last_seen)
    capped = min(elapsed, OFFLINE_CAP_SECONDS)
    growth_seconds = min(elapsed, OFFLINE_GROWTH_CAP_SECONDS)

    growth_per_sec = float(state.get("growthRate", 0) or 0)

    # idle income is a flat rate while away, regardless of the active rate
    cash = round(IDLE_INCOME_PER_MIN * (capped / 60.0), 2)
    height = growth_per_sec * growth_seconds

    state["treeCash"] = round(float(state.get("treeCash", 0) or 0) + cash, 2)
    state["height"] = max(0.0, float(state.get("height", 0) or 0) + height)
    state["totalEarned"] = round(
        float(state.get("totalEarned", 0) or 0) + cash, 2
    )
    state["lastSeen"] = now

    return state, {
        "seconds": capped,
        "growthSeconds": growth_seconds,
        "cashEarned": cash,
        "growthMeters": round(height, 2),
    }


def persist_state(conn, user_id, slot, state):
    now = int(time.time())
    payload = json.dumps(state, separators=(",", ":"))
    if len(payload.encode("utf-8")) > MAX_STATE_BYTES:
        raise ValueError("state too large")
    conn.execute(
        """
        INSERT INTO saves (user_id, slot, state, updated_at, last_seen) VALUES (?,?,?,?,?)
        ON CONFLICT(user_id, slot) DO UPDATE SET
            state=excluded.state, updated_at=excluded.updated_at, last_seen=excluded.last_seen
        """,
        (user_id, slot, payload, now, now),
    )


def load_state(conn, user_id, slot, grant_offline=True):
    row = conn.execute(
        "SELECT state, last_seen FROM saves WHERE user_id=? AND slot=?", (user_id, slot)
    ).fetchone()
    if not row:
        return None, None
    state = json.loads(row["state"])
    offline = None
    if grant_offline:
        state, offline = apply_offline(state, row["last_seen"])
        persist_state(conn, user_id, slot, state)
    return state, offline


def slot_meta(state, slot, updated_at):
    return {
        "slot": slot,
        "species": state.get("species", "oak"),
        "height": round(float(state.get("height", 0) or 0), 2),
        "level": state.get("level", 1),
        "cash": state.get("treeCash", 0),
        "updatedAt": updated_at,
        "createdAt": state.get("createdAt", updated_at),
    }


# ---------------------------------------------------------------------------
# HTTP handling
# ---------------------------------------------------------------------------

MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".mp3": "audio/mpeg",
    ".webp": "image/webp",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "GrowATree/1.0"

    # -- helpers ------------------------------------------------------------

    def log_message(self, fmt, *args):  # quieter logs
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))

    def send_json(self, obj, status=200):
        body = json.dumps(obj, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_STATE_BYTES:
            return {}
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return None

    def bearer_token(self):
        auth = self.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            return auth[7:].strip()
        return None

    # -- routing ------------------------------------------------------------

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/health":
            return self.send_json({"ok": True, "service": "growatree", "time": int(time.time())})
        if path.startswith("/api/"):
            if path == "/api/me":
                return self.api_me()
            if path == "/api/load":
                return self.api_load()
            if path == "/api/slots":
                return self.api_slots()
            return self.send_json({"error": "not found"}, 404)
        return self.serve_static(path)

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/register":
            return self.api_register()
        if path == "/api/login":
            return self.api_login()
        if path == "/api/logout":
            return self.api_logout()
        if path == "/api/save":
            return self.api_save()
        if path == "/api/slot-delete":
            return self.api_slot_delete()
        return self.send_json({"error": "not found"}, 404)

    # -- API ----------------------------------------------------------------

    def api_register(self):
        data = self.read_json()
        if data is None:
            return self.send_json({"error": "invalid JSON"}, 400)
        username = (data.get("username") or "").strip()
        password = data.get("password") or ""
        if not (3 <= len(username) <= 20 and username.isalnum()):
            return self.send_json({"error": "Username must be 3-20 letters/numbers."}, 400)
        if len(password) < 6:
            return self.send_json({"error": "Password must be at least 6 characters."}, 400)

        with _db_lock, db() as conn:
            exists = conn.execute(
                "SELECT 1 FROM users WHERE username=?", (username,)
            ).fetchone()
            if exists:
                return self.send_json({"error": "That username is taken."}, 409)
            cur = conn.execute(
                "INSERT INTO users (username, pass_hash, created_at) VALUES (?,?,?)",
                (username, hash_password(password), int(time.time())),
            )
            user_id = cur.lastrowid
            token = new_session(conn, user_id)
            return self.send_json({"token": token, "user": {"id": user_id, "username": username}})

    def api_login(self):
        data = self.read_json()
        if data is None:
            return self.send_json({"error": "invalid JSON"}, 400)
        username = (data.get("username") or "").strip()
        password = data.get("password") or ""
        with _db_lock, db() as conn:
            row = conn.execute(
                "SELECT id, pass_hash FROM users WHERE username=?", (username,)
            ).fetchone()
            if not row or not verify_password(password, row["pass_hash"]):
                return self.send_json({"error": "Incorrect username or password."}, 401)
            token = new_session(conn, row["id"])
            return self.send_json({"token": token, "user": {"id": row["id"], "username": username}})

    def api_logout(self):
        with _db_lock, db() as conn:
            token = self.bearer_token()
            if token:
                conn.execute("DELETE FROM sessions WHERE token=?", (token,))
            return self.send_json({"ok": True})

    def api_me(self):
        token = self.bearer_token()
        with _db_lock, db() as conn:
            user_id = auth_user(conn, token)
            if not user_id:
                return self.send_json({"error": "Not signed in."}, 401)
            row = conn.execute("SELECT id, username, created_at FROM users WHERE id=?", (user_id,)).fetchone()
            return self.send_json({
                "user": {"id": row["id"], "username": row["username"], "created_at": row["created_at"]},
            })

    def query_param(self, key, default=None):
        q = self.path.split("?", 1)
        if len(q) > 1:
            for part in q[1].split("&"):
                if "=" in part:
                    k, v = part.split("=", 1)
                    if k == key:
                        return v
        return default

    def api_load(self):
        token = self.bearer_token()
        slot = int(self.query_param("slot", "0") or 0)
        with _db_lock, db() as conn:
            user_id = auth_user(conn, token)
            if not user_id:
                return self.send_json({"error": "Not signed in."}, 401)
            state, offline = load_state(conn, user_id, slot, grant_offline=True)
            return self.send_json({"state": state, "offline": offline})

    def api_slots(self):
        token = self.bearer_token()
        with _db_lock, db() as conn:
            user_id = auth_user(conn, token)
            if not user_id:
                return self.send_json({"error": "Not signed in."}, 401)
            rows = conn.execute(
                "SELECT slot, state, updated_at FROM saves WHERE user_id=? ORDER BY slot", (user_id,)
            ).fetchall()
            metas = []
            for r in rows:
                try:
                    state = json.loads(r["state"])
                except ValueError:
                    continue
                metas.append(slot_meta(state, r["slot"], r["updated_at"]))
            return self.send_json({"slots": metas})

    def api_save(self):
        token = self.bearer_token()
        data = self.read_json()
        if data is None:
            return self.send_json({"error": "invalid JSON"}, 400)
        state = data.get("state")
        slot = int(data.get("slot", 0) or 0)
        if not isinstance(state, dict):
            return self.send_json({"error": "state must be an object"}, 400)
        try:
            with _db_lock, db() as conn:
                user_id = auth_user(conn, token)
                if not user_id:
                    return self.send_json({"error": "Not signed in."}, 401)
                persist_state(conn, user_id, slot, state)
                return self.send_json({"ok": True, "savedAt": int(time.time())})
        except ValueError:
            return self.send_json({"error": "Save data too large."}, 413)

    def api_slot_delete(self):
        token = self.bearer_token()
        data = self.read_json()
        slot = int(data.get("slot", -1)) if data else -1
        with _db_lock, db() as conn:
            user_id = auth_user(conn, token)
            if not user_id:
                return self.send_json({"error": "Not signed in."}, 401)
            conn.execute("DELETE FROM saves WHERE user_id=? AND slot=?", (user_id, slot))
            return self.send_json({"ok": True})

    # -- static -------------------------------------------------------------

    def serve_static(self, path):
        rel = path.lstrip("/")
        if rel in ("", "/"):
            rel = "index.html"
        rel = rel.split("?", 1)[0]
        safe = os.path.normpath(os.path.join(BASE_DIR, rel))
        if not safe.startswith(BASE_DIR) or not os.path.isfile(safe):
            return self.send_json({"error": "not found"}, 404)
        ext = os.path.splitext(safe)[1].lower()
        ctype = MIME.get(ext, "application/octet-stream")
        try:
            with open(safe, "rb") as f:
                body = f.read()
        except OSError:
            return self.send_json({"error": "not found"}, 404)
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache" if ext in (".html", ".js", ".css") else "max-age=3600")
        self.end_headers()
        self.wfile.write(body)


def main():
    db_dir = os.path.dirname(DB_PATH)
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Grow a Tree server running at http://{HOST}:{PORT}")
    print(f"Database: {DB_PATH}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
