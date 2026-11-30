"""Storage for escalations (farmer -> extension officer).

Default: SQLite plus photo files in the /data volume (docker compose).
Serverless hosting (Vercel) has no persistent disk, so if an Upstash Redis REST URL and token are set
(KV_REST_API_URL / KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) the same
functions store everything in Redis instead. No key means SQLite, so the app still starts with nothing set.
"""
import base64
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import httpx

_default_dir = "/tmp/kisan" if os.getenv("VERCEL") else str(Path(__file__).parent / "local-data")
DATA_DIR = Path(os.getenv("DATA_DIR") or _default_dir)
DB_PATH = DATA_DIR / "kisan.db"
PHOTO_DIR = DATA_DIR / "photos"


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# ================================================================== Redis (Upstash REST) backend

def _kv_cfg():
    url = os.getenv("KV_REST_API_URL") or os.getenv("UPSTASH_REDIS_REST_URL")
    token = os.getenv("KV_REST_API_TOKEN") or os.getenv("UPSTASH_REDIS_REST_TOKEN")
    return (url, token) if url and token else None


def using_redis() -> bool:
    return _kv_cfg() is not None


def _cmd(*args):
    """One Redis command over Upstash's REST API. Tests replace this function with an in-memory fake."""
    url, token = _kv_cfg()
    r = httpx.post(url, headers={"Authorization": f"Bearer {token}"}, json=[str(a) for a in args], timeout=8.0)
    r.raise_for_status()
    return r.json().get("result")


def _kv_create(device_id, lang, transcript, crop, lat, lon, reason, photo_bytes, photo_note, summary) -> int:
    esc_id = int(_cmd("INCR", "kv:esc:id"))
    rec = {"id": esc_id, "device_id": device_id, "created_at": now(), "lang": lang, "transcript": transcript, "crop": crop, "lat": lat,
           "lon": lon, "reason": reason, "photo_note": photo_note, "summary": summary, "status": "open", "has_photo": bool(photo_bytes),
           "reply_text": None, "reply_lang": None, "reply_original": None, "replied_at": None}
    if photo_bytes:
        _cmd("SET", f"kv:photo:{esc_id}", base64.b64encode(photo_bytes).decode())
    _cmd("SET", f"kv:esc:{esc_id}", json.dumps(rec))
    _cmd("RPUSH", "kv:esc:index", esc_id)
    return esc_id


def _kv_all() -> list:
    ids = _cmd("LRANGE", "kv:esc:index", 0, -1) or []
    if not ids:
        return []
    raw = _cmd("MGET", *[f"kv:esc:{i}" for i in ids]) or []
    rows = [json.loads(x) for x in raw if x]
    return sorted(rows, key=lambda r: -r["id"])[:200]


def _kv_get(esc_id: int):
    raw = _cmd("GET", f"kv:esc:{esc_id}")
    return json.loads(raw) if raw else None


# ================================================================== SQLite backend

def _conn():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    PHOTO_DIR.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    return c


def init():
    if using_redis():
        return
    with _conn() as c:
        c.execute(
            """CREATE TABLE IF NOT EXISTS escalations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                device_id TEXT, created_at TEXT, lang TEXT, transcript TEXT, crop TEXT,
                lat REAL, lon REAL, reason TEXT, photo_path TEXT, photo_note TEXT,
                status TEXT DEFAULT 'open',
                reply_text TEXT, reply_lang TEXT, reply_original TEXT, replied_at TEXT)"""
        )
        cols = [r["name"] for r in c.execute("PRAGMA table_info(escalations)")]
        if "summary" not in cols:  # what the app understood, shown to the officer (JSON text)
            c.execute("ALTER TABLE escalations ADD COLUMN summary TEXT")


def _ensure():
    """Serverless instances start cold: make sure the table exists before the first query."""
    if not using_redis() and not DB_PATH.exists():
        init()


# ================================================================== public API (same for both backends)

def create(device_id, lang, transcript, crop, lat, lon, reason, photo_bytes=None, photo_note=None, summary=None) -> int:
    if using_redis():
        return _kv_create(device_id, lang, transcript, crop, lat, lon, reason, photo_bytes, photo_note, summary)
    _ensure()
    with _conn() as c:
        cur = c.execute(
            "INSERT INTO escalations (device_id, created_at, lang, transcript, crop, lat, lon, reason, photo_note, summary) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (device_id, now(), lang, transcript, crop, lat, lon, reason, photo_note, summary),
        )
        esc_id = cur.lastrowid
        if photo_bytes:
            path = PHOTO_DIR / f"{esc_id}.jpg"
            path.write_bytes(photo_bytes)
            c.execute("UPDATE escalations SET photo_path=? WHERE id=?", (str(path), esc_id))
        return esc_id


def _row(r):
    d = dict(r)
    d["has_photo"] = bool(d.pop("photo_path"))
    return d


def list_all():
    if using_redis():
        return _kv_all()
    _ensure()
    with _conn() as c:
        return [_row(r) for r in c.execute("SELECT * FROM escalations ORDER BY id DESC LIMIT 200")]


def get(esc_id: int):
    if using_redis():
        return _kv_get(esc_id)
    _ensure()
    with _conn() as c:
        r = c.execute("SELECT * FROM escalations WHERE id=?", (esc_id,)).fetchone()
        if not r:
            return None
        d = dict(r)
        d["has_photo"] = bool(d.get("photo_path"))
        return d


def photo_bytes(esc_id: int):
    """The stored photo as JPEG bytes, or None."""
    if using_redis():
        raw = _cmd("GET", f"kv:photo:{esc_id}")
        return base64.b64decode(raw) if raw else None
    row = get(esc_id)
    return Path(row["photo_path"]).read_bytes() if row and row.get("photo_path") and Path(row["photo_path"]).exists() else None


def reply(esc_id: int, text: str, reply_lang: str, original: str):
    if using_redis():
        rec = _kv_get(esc_id)
        if rec:
            rec.update({"status": "replied", "reply_text": text, "reply_lang": reply_lang, "reply_original": original, "replied_at": now()})
            _cmd("SET", f"kv:esc:{esc_id}", json.dumps(rec))
        return
    _ensure()
    with _conn() as c:
        c.execute(
            "UPDATE escalations SET status='replied', reply_text=?, reply_lang=?, reply_original=?, replied_at=? WHERE id=?",
            (text, reply_lang, original, now(), esc_id),
        )


def replies_for(device_id: str):
    if using_redis():
        rows = [r for r in _kv_all() if r["device_id"] == device_id and r["status"] == "replied"]
        return sorted(({"id": r["id"], "reply_text": r["reply_text"], "reply_lang": r["reply_lang"], "replied_at": r["replied_at"]} for r in rows), key=lambda r: r["id"])
    _ensure()
    with _conn() as c:
        rows = c.execute(
            "SELECT id, reply_text, reply_lang, replied_at FROM escalations WHERE device_id=? AND status='replied' ORDER BY id", (device_id,)
        )
        return [dict(r) for r in rows]


def open_for(device_id: str):
    if using_redis():
        return sorted(r["id"] for r in _kv_all() if r["device_id"] == device_id and r["status"] == "open")
    _ensure()
    with _conn() as c:
        rows = c.execute("SELECT id FROM escalations WHERE device_id=? AND status='open'", (device_id,))
        return [r["id"] for r in rows]
