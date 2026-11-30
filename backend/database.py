"""SQLite storage for escalations (farmer -> extension officer). The file lives in the /data volume."""
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

DATA_DIR = Path(os.getenv("DATA_DIR", str(Path(__file__).parent / "local-data")))
DB_PATH = DATA_DIR / "kisan.db"
PHOTO_DIR = DATA_DIR / "photos"


def _conn():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    PHOTO_DIR.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    return c


def init():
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


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def create(device_id, lang, transcript, crop, lat, lon, reason, photo_bytes=None, photo_note=None, summary=None) -> int:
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
    with _conn() as c:
        return [_row(r) for r in c.execute("SELECT * FROM escalations ORDER BY id DESC LIMIT 200")]


def get(esc_id: int):
    with _conn() as c:
        r = c.execute("SELECT * FROM escalations WHERE id=?", (esc_id,)).fetchone()
        return dict(r) if r else None


def reply(esc_id: int, text: str, reply_lang: str, original: str):
    with _conn() as c:
        c.execute(
            "UPDATE escalations SET status='replied', reply_text=?, reply_lang=?, reply_original=?, replied_at=? WHERE id=?",
            (text, reply_lang, original, now(), esc_id),
        )


def replies_for(device_id: str):
    with _conn() as c:
        rows = c.execute(
            "SELECT id, reply_text, reply_lang, replied_at FROM escalations WHERE device_id=? AND status='replied' ORDER BY id", (device_id,)
        )
        return [dict(r) for r in rows]


def open_for(device_id: str):
    with _conn() as c:
        rows = c.execute("SELECT id FROM escalations WHERE device_id=? AND status='open'", (device_id,))
        return [r["id"] for r in rows]
