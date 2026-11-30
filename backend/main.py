"""Kisan Vaani API (FastAPI). Stateless understanding + SQLite escalations."""
import os
from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

import chat as chat_mod
import database as db
import providers
import understand as u


@asynccontextmanager
async def lifespan(_):
    db.init()
    yield


app = FastAPI(title="Kisan Vaani API", lifespan=lifespan)


@app.get("/api/health")
def health():
    keys = {"sarvam": bool(os.getenv("SARVAM_API_KEY")), "gemini": bool(os.getenv("GEMINI_API_KEY")),
            "groq": bool(os.getenv("GROQ_API_KEY")), "anthropic": bool(os.getenv("ANTHROPIC_API_KEY"))}
    llm = providers.llm_name() or "none"
    return {
        "status": "ok",
        "stt": "sarvam" if keys["sarvam"] else "browser",
        "tts": "sarvam" if keys["sarvam"] else "browser",
        "understanding": "rules" if llm == "none" else f"rules+{llm}",
        "llm": llm,
        "weather": "open-meteo",
        "keys": keys,
        "kb": "demo data",
        "kb_entries": len(u.KB),
        "models": {  # which exact models are configured (never the keys)
            "stt": providers.settings()["sarvam_stt_model"] if keys["sarvam"] else "browser Web Speech API",
            "tts": providers.settings()["sarvam_tts_model"] if keys["sarvam"] else "browser speechSynthesis",
            "llm": {"gemini": providers.settings()["gemini_model"], "groq": providers.settings()["groq_model"],
                    "claude": providers.settings()["anthropic_model"]}.get(llm, "none"),
        },
    }


class ChatIn(BaseModel):
    messages: list[dict]
    context: dict = {}
    lang: str = "te"
    lat: float | None = None
    lon: float | None = None
    images: list[str] = []


@app.post("/api/chat")
def chat(body: ChatIn):
    """Context-aware farm chat. The farmer's uploaded context and live field data are added on the server."""
    return chat_mod.chat_reply(body.model_dump())


@app.post("/api/context/extract")
async def context_extract(file: UploadFile | None = File(None), text: str = Form("")):
    """Read a soil report, NDVI file, farm-details file or photo and return structured farm context."""
    data = await file.read() if file else None
    if data and len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "file too large")
    return chat_mod.extract_context(data, (file.content_type if file else "") or "", (file.filename if file else "") or "", text)


@app.get("/api/field-weather")
def field_weather(lat: float | None = None, lon: float | None = None):
    use_lat = lat if lat is not None else providers.DEFAULT_LAT
    use_lon = lon if lon is not None else providers.DEFAULT_LON
    return {**providers.field_weather(use_lat, use_lon), "lat": use_lat, "lon": use_lon, "is_default": lat is None}


@app.get("/api/kb")
def kb_list():
    """The whole demo knowledge base, for the Crop library page. Advice text is exactly what the voice flow speaks."""
    labels = u.SYN["labels"]
    entries = []
    for e in u.KB:
        entries.append({
            "id": e["id"], "crop": e["crop"], "generic": bool(e.get("generic")), "source": e["source"],
            "plant_part": e["plant_part"], "weather_note": e.get("weather_note", ""), "reply": e["reply"],
            "symptoms": {lang: [labels["symptoms"][t][lang] for t in e["symptoms"] if t in labels["symptoms"]][:5]
                         for lang in ("en", "te", "hi", "ta")},
        })
    return {"entries": entries, "crops": labels["crops"], "note": "Demo data, not agronomic advice. Never contains doses."}


@app.get("/api/weather")
def weather(lat: float | None = None, lon: float | None = None):
    """Rain for the past 3 and next 3 days at the farmer's location (Warangal if none given)."""
    use_lat = lat if lat is not None else providers.DEFAULT_LAT
    use_lon = lon if lon is not None else providers.DEFAULT_LON
    return {**providers.get_weather(use_lat, use_lon), "lat": use_lat, "lon": use_lon, "is_default": lat is None}


@app.get("/api/providers/check")
def providers_check():
    """Live-test every configured key (one tiny call each) so setup problems show up before a demo."""
    return providers.check_providers()


@app.post("/api/photo")
async def photo_read(photo: UploadFile = File(...), lang: str = Form("te")):
    """Read a crop photo with the vision LLM (if a key is set). Returns canonical fields to feed /api/understand."""
    data = await photo.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "photo too large")
    if not providers.llm_name():
        return {"available": False, "has_fields": False, "note": "", "fields": {}}
    raw = providers.vision_extract(data)
    if not raw:
        return {"available": True, "has_fields": False, "note": "", "fields": {}}
    f = u.empty_fields()
    u.apply_llm(f, raw)  # keeps only canonical vocabulary
    keep = {"crop": f["crop"], "symptoms": f["symptoms"], "parts": f["parts"]}
    note = str(raw.get("note") or "")[:240]
    if note and lang in ("te", "hi", "ta"):  # the farmer should read the note in their own language
        note = providers.llm_translate(note, lang) or note
    return {"available": True, "has_fields": bool(f["crop"] or f["symptoms"]), "note": note, "fields": keep}


class UnderstandIn(BaseModel):
    transcript: str = ""
    confidence: float | None = None
    lang: str = "te"
    context: dict = {}
    lat: float | None = None
    lon: float | None = None
    stt_lang: str | None = None
    photo_fields: dict | None = None
    strict_noise: bool | None = None


# ------------------------------------------------------------------ optional Sarvam voice

@app.post("/api/stt")
async def stt(audio: UploadFile = File(...), lang: str = Form("")):
    if not os.getenv("SARVAM_API_KEY"):
        raise HTTPException(501, "SARVAM_API_KEY not set: the browser speech engine is used instead")
    out, err = providers.sarvam_stt_call(await audio.read(), audio.content_type or "")
    if not out:
        raise HTTPException(502, f"Sarvam speech-to-text failed: {err}")
    return out


class TtsIn(BaseModel):
    text: str
    lang: str = "te-IN"
    pace: float = 1.0


@app.post("/api/tts")
def tts(body: TtsIn):
    if not os.getenv("SARVAM_API_KEY"):
        raise HTTPException(501, "SARVAM_API_KEY not set: the browser voice is used instead")
    out = providers.sarvam_tts(body.text, body.lang, body.pace)
    if not out:
        raise HTTPException(502, "Sarvam text-to-speech failed")
    return out


@app.post("/api/understand")
def understand(body: UnderstandIn):
    return u.understand(body.model_dump())


# ------------------------------------------------------------------ escalations

@app.post("/api/escalations")
async def create_escalation(
    device_id: str = Form(...),
    lang: str = Form("te"),
    transcript: str = Form(""),
    crop: str = Form(""),
    lat: float | None = Form(None),
    lon: float | None = Form(None),
    reason: str = Form("farmer_request"),
    summary: str = Form(""),
    photo: UploadFile | None = File(None),
):
    data = await photo.read() if photo else None
    if data and len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "photo too large")
    note = providers.vision_note(data) if data else None  # optional: only if an LLM key is set
    esc_id = db.create(device_id, lang, transcript, crop, lat, lon, reason, data, note, summary[:4000] or None)
    return {"id": esc_id}


@app.get("/api/escalations")
def list_escalations():
    return db.list_all()


@app.get("/api/escalations/{esc_id}/photo")
def escalation_photo(esc_id: int):
    row = db.get(esc_id)
    if not row or not row["photo_path"]:
        raise HTTPException(404)
    return FileResponse(row["photo_path"], media_type="image/jpeg")


class ReplyIn(BaseModel):
    text: str
    reply_lang: str = "te"


@app.post("/api/escalations/{esc_id}/reply")
def reply_escalation(esc_id: int, body: ReplyIn):
    if not db.get(esc_id):
        raise HTTPException(404)
    text = body.text.strip()
    if not text:
        raise HTTPException(400, "empty reply")
    translated = providers.llm_translate(text, body.reply_lang)  # None if no LLM key
    db.reply(esc_id, translated or text, body.reply_lang, text)
    return {"id": esc_id, "translated": bool(translated), "reply_text": translated or text}


@app.get("/api/replies")
def replies(device_id: str):
    """Polled by the farmer screen every 5 seconds."""
    return {"replies": db.replies_for(device_id), "open": db.open_for(device_id)}


# ------------------------------------------------------------------ single-container mode (Render / Railway)
# If STATIC_DIR points at the built frontend, this API also serves it, so one container is enough.
# With docker compose this is unused: nginx serves the frontend there.
_static = os.getenv("STATIC_DIR")
if _static and Path(_static).is_dir():
    from fastapi.staticfiles import StaticFiles

    app.mount("/assets", StaticFiles(directory=Path(_static) / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        f = Path(_static) / path
        return FileResponse(f if path and f.is_file() else Path(_static) / "index.html")
