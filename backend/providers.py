"""Third-party providers, each behind one small function so any of them can be swapped.

- Weather: Open-Meteo (no key).
- LLM extraction / translation / photo note: optional (Gemini or Anthropic key).
- Sarvam speech-to-text / text-to-speech: optional (SARVAM_API_KEY).
Every function fails soft: no key or any error returns None / ok=False and the app carries on.
"""
import base64
import json
import os
import re
import time

import httpx

DEFAULT_LAT = float(os.getenv("DEFAULT_LAT", "17.97") or 17.97)
DEFAULT_LON = float(os.getenv("DEFAULT_LON", "79.59") or 79.59)

_weather_cache: dict = {}


# ------------------------------------------------------------------ weather (no key)

def get_weather(lat: float, lon: float) -> dict:
    """Rain in the past 3 and next 3 days from Open-Meteo. Cached for 30 minutes."""
    key = (round(lat, 2), round(lon, 2))
    hit = _weather_cache.get(key)
    if hit and time.time() - hit[0] < 1800:
        return hit[1]
    try:
        r = httpx.get(
            "https://api.open-meteo.com/v1/forecast",
            params={"latitude": lat, "longitude": lon, "daily": "precipitation_sum", "past_days": 3,
                    "forecast_days": 4, "timezone": "auto"},
            timeout=4.0,
        )
        r.raise_for_status()
        rain = [x or 0.0 for x in r.json()["daily"]["precipitation_sum"]]
        # index 0-2 = past 3 days, 3 = today, 4-6 = next 3 days
        out = {"ok": True, "past_mm": round(sum(rain[0:3]), 1), "next_mm": round(sum(rain[4:7]), 1), "source": "open-meteo"}
    except Exception as e:  # network blocked, timeout, bad JSON
        out = {"ok": False, "past_mm": None, "next_mm": None, "source": "open-meteo", "error": type(e).__name__}
    _weather_cache[key] = (time.time(), out)
    return out


# ------------------------------------------------------------------ LLM (optional)

GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL", "claude-haiku-5-5")


def llm_name():
    """Which LLM is active: 'gemini', 'claude' or None. Gemini is tried first."""
    if os.getenv("GEMINI_API_KEY"):
        return "gemini"
    if os.getenv("ANTHROPIC_API_KEY"):
        return "claude"
    return None


def _llm_call(prompt: str, image: bytes | None = None, want_json: bool = False) -> str | None:
    """One thin call to whichever LLM key is set. Returns text, or None on any problem."""
    name = llm_name()
    try:
        if name == "gemini":
            parts: list = [{"text": prompt}]
            if image:
                parts.append({"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(image).decode()}})
            body: dict = {"contents": [{"parts": parts}], "generationConfig": {"temperature": 0}}
            if want_json:
                body["generationConfig"]["responseMimeType"] = "application/json"
            r = httpx.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent",
                headers={"x-goog-api-key": os.environ["GEMINI_API_KEY"]}, json=body, timeout=12.0)
            r.raise_for_status()
            return r.json()["candidates"][0]["content"]["parts"][0]["text"]
        if name == "claude":
            content: list = [{"type": "text", "text": prompt}]
            if image:
                content.insert(0, {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                                               "data": base64.b64encode(image).decode()}})
            r = httpx.post(
                "https://api.anthropic.com/v1/messages",
                headers={"x-api-key": os.environ["ANTHROPIC_API_KEY"], "anthropic-version": "2023-06-01"},
                json={"model": ANTHROPIC_MODEL, "max_tokens": 400, "messages": [{"role": "user", "content": content}]},
                timeout=12.0)
            r.raise_for_status()
            return r.json()["content"][0]["text"]
    except Exception:
        return None
    return None


def llm_extract(transcript: str, lang: str):
    """Ask the LLM to fill the same fields the rules fill, using ONLY our canonical vocabulary.
    It never writes advice: the answer always comes from kb.json."""
    if not llm_name():
        return None
    import understand as u  # late import: understand imports this module

    tags = sorted({t for e in u.KB for t in e["symptoms"]})
    prompt = (
        "You extract fields from a farmer's spoken sentence (Telugu, Hindi, Tamil or English, possibly mixed or romanised).\n"
        f"Allowed crops: {sorted(u.SYN['crops'])}\nAllowed symptom tags: {tags}\nAllowed plant parts: {sorted(u.SYN['parts'])}\n"
        'Reply with JSON only: {"crop": string|null, "symptoms": [tags], "parts": [parts], "onset": string|null, "spread": "most"|"few"|null}.\n'
        "Use only allowed values. If unsure, leave null or empty. Do not give advice.\n"
        f"Sentence: {transcript}"
    )
    text = _llm_call(prompt, want_json=True)
    if not text:
        return None
    try:
        data = json.loads(re.search(r"\{.*\}", text, re.S).group(0))
        data["_provider"] = llm_name()
        return data
    except Exception:
        return None


def llm_translate(text: str, target_lang: str):
    """Translate an officer's reply into the farmer's language. None if no LLM key or on failure."""
    if not llm_name():
        return None
    names = {"te": "Telugu (Telangana spoken style)", "hi": "Hindi", "ta": "Tamil", "en": "English"}
    prompt = (
        f"Translate this message from an agricultural extension officer into {names.get(target_lang, 'Telugu')}, in simple spoken style "
        "for a farmer. Do not add, remove or change any advice. If it is already in that language, return it unchanged. "
        f"Output only the translation.\n\n{text}"
    )
    out = _llm_call(prompt)
    return out.strip() if out else None


def vision_note(image_bytes: bytes):
    """One-line description of the photo for the officer. None without an LLM key."""
    if not llm_name() or not image_bytes:
        return None
    out = _llm_call(
        "In one short sentence, describe only what is visibly wrong with this crop photo (leaf, fruit or plant symptoms). "
        "No pesticide names, no doses, no certainty about the diagnosis.", image=image_bytes)
    return out.strip()[:300] if out else None


# ------------------------------------------------------------------ Sarvam voice (optional)

def sarvam_stt(audio: bytes, content_type: str):
    key = os.getenv("SARVAM_API_KEY")
    if not key:
        return None
    try:
        r = httpx.post(
            "https://api.sarvam.ai/speech-to-text", headers={"api-subscription-key": key},
            files={"file": ("speech.webm", audio, content_type or "audio/webm")},
            data={"model": os.getenv("SARVAM_STT_MODEL", "saarika:v2.5"), "language_code": "unknown"}, timeout=25.0)
        r.raise_for_status()
        d = r.json()
        return {"transcript": d.get("transcript", ""), "language_code": d.get("language_code")}
    except Exception:
        return None


def sarvam_tts(text: str, lang_code: str):
    key = os.getenv("SARVAM_API_KEY")
    if not key:
        return None
    try:
        r = httpx.post(
            "https://api.sarvam.ai/text-to-speech", headers={"api-subscription-key": key},
            json={"text": text[:1500], "target_language_code": lang_code, "model": os.getenv("SARVAM_TTS_MODEL", "bulbul:v2"),
                  "speaker": os.getenv("SARVAM_SPEAKER", "anushka")}, timeout=25.0)
        r.raise_for_status()
        return {"audio": r.json()["audios"][0], "mime": "audio/wav"}
    except Exception:
        return None
