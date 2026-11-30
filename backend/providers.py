"""Third-party providers, each behind small functions so any of them can be swapped.

- Weather: Open-Meteo (no key).
- LLM extraction / translation / photo note: optional (Gemini or Anthropic key).
- Sarvam speech-to-text / text-to-speech: optional (SARVAM_API_KEY).
Every function fails soft: no key or any error returns None / ok=False and the app carries on.
Run `check_providers()` (or open /api/providers/check) to test each configured key with a live call.
"""
import base64
import io
import json
import os
import re
import time
import wave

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
            params={"latitude": lat, "longitude": lon, "daily": "precipitation_sum,precipitation_probability_max",
                    "past_days": 3, "forecast_days": 4, "timezone": "auto"},
            timeout=4.0,
        )
        r.raise_for_status()
        daily = r.json()["daily"]
        rain = [x or 0.0 for x in daily["precipitation_sum"]]
        probs = daily.get("precipitation_probability_max") or [None] * len(rain)
        # index 0-2 = past 3 days, 3 = today, 4-6 = next 3 days
        kinds = ["past", "past", "past", "today", "next", "next", "next"]
        days = [{"date": d, "mm": round(m, 1), "prob": p, "kind": kinds[i] if i < len(kinds) else "next"}
                for i, (d, m, p) in enumerate(zip(daily["time"], rain, probs))]
        out = {"ok": True, "past_mm": round(sum(rain[0:3]), 1), "next_mm": round(sum(rain[4:7]), 1), "days": days, "source": "open-meteo"}
    except Exception as e:  # network blocked, timeout, bad JSON
        out = {"ok": False, "past_mm": None, "next_mm": None, "source": "open-meteo", "error": type(e).__name__}
    _weather_cache[key] = (time.time(), out)
    return out


# ------------------------------------------------------------------ settings (all overridable from .env)

def _env(name: str, default: str) -> str:
    return (os.getenv(name) or default).strip()


def settings() -> dict:
    """Every tunable provider parameter and its current value (never includes the keys themselves)."""
    return {
        "sarvam_stt_model": _env("SARVAM_STT_MODEL", "saaras:v4"),
        "sarvam_stt_mode": _env("SARVAM_STT_MODE", "transcribe"),
        "sarvam_tts_model": _env("SARVAM_TTS_MODEL", "bulbul:v4-flash"),
        "sarvam_speaker_te": _env("SARVAM_SPEAKER_TE", "kavitha_te_conversation"),
        "sarvam_speaker_hi": _env("SARVAM_SPEAKER_HI", "simran_hi_conversation"),
        "sarvam_speaker_ta": _env("SARVAM_SPEAKER_TA", "vijay_ta_narration"),
        "sarvam_speaker_en": _env("SARVAM_SPEAKER_EN", "simran_en_customer"),
        "gemini_model": _env("GEMINI_MODEL", "gemini-3.5-flash-lite"),
        "groq_model": _env("GROQ_MODEL", "openai/gpt-oss-120b"),
        "groq_vision_model": _env("GROQ_VISION_MODEL", "qwen/qwen3.8-27b"),
        "anthropic_model": _env("ANTHROPIC_MODEL", "claude-haiku-5-5"),
        "llm_provider": _env("LLM_PROVIDER", "auto"),
    }


def _err(r: httpx.Response) -> str:
    return f"HTTP {r.status_code}: {r.text[:140].strip()}"


# ------------------------------------------------------------------ LLM (optional)

# If the configured Gemini model is retired (Google retires models on a schedule), try these next.
GEMINI_FALLBACKS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash-lite"]
_gemini_working: dict = {}


def llm_name():
    """Which LLM is active: 'gemini', 'claude' or None. LLM_PROVIDER=gemini|anthropic forces one; auto tries Gemini first."""
    pref = settings()["llm_provider"].lower()
    pref = "claude" if pref == "anthropic" else pref
    have = {"gemini": bool(os.getenv("GEMINI_API_KEY")), "groq": bool(os.getenv("GROQ_API_KEY")),
            "claude": bool(os.getenv("ANTHROPIC_API_KEY"))}
    if have.get(pref):
        return pref
    for name in ("gemini", "groq", "claude"):  # auto: first key that is set
        if have[name]:
            return name
    return None


def _gemini(prompt: str, image: bytes | None = None, want_json: bool = False):
    """Returns (text, error). Tries the configured model, then known fallbacks if a model is gone (404)."""
    key = os.getenv("GEMINI_API_KEY", "")
    parts: list = [{"text": prompt}]
    if image:
        parts.append({"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(image).decode()}})
    body: dict = {"contents": [{"parts": parts}], "generationConfig": {"temperature": 0, "maxOutputTokens": 2048}}
    if want_json:
        body["generationConfig"]["responseMimeType"] = "application/json"
    models = []
    for m in [_gemini_working.get("m"), settings()["gemini_model"], *GEMINI_FALLBACKS]:
        if m and m not in models:
            models.append(m)
    last = "no model tried"
    for m in models:
        try:
            r = httpx.post(f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent",
                           headers={"x-goog-api-key": key}, json=body, timeout=15.0)
        except Exception as e:
            return None, f"network: {type(e).__name__}"
        if r.status_code == 200:
            try:
                _gemini_working["m"] = m
                return r.json()["candidates"][0]["content"]["parts"][0]["text"], None
            except Exception:
                last = "unexpected response shape"
                continue
        last = f"{m}: {_err(r)}"
        if r.status_code in (401, 403, 429) or "API key not valid" in r.text:  # bad key or quota: other models will not help
            return None, ("invalid API key: " if "API key not valid" in r.text else "") + last
    return None, last


_groq_working: dict = {}


def _groq(prompt: str, image: bytes | None = None, want_json: bool = False):
    """Groq's OpenAI-compatible API. Returns (text, error). Retired model IDs fall through to the next one."""
    key = os.getenv("GROQ_API_KEY", "")
    s = settings()
    if image:  # only vision models accept images; Groq's is a preview model, so it is configurable
        models = [s["groq_vision_model"]]
        content: object = [{"type": "text", "text": prompt},
                           {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(image).decode()}}]
    else:
        models = []
        for m in [_groq_working.get("m"), s["groq_model"], "openai/gpt-oss-120b", "openai/gpt-oss-20b"]:
            if m and m not in models:
                models.append(m)
        content = prompt
    last = "no model tried"
    for m in models:
        body: dict = {"model": m, "messages": [{"role": "user", "content": content}], "temperature": 0, "max_completion_tokens": 1500}
        if want_json:
            body["response_format"] = {"type": "json_object"}
        variants = [dict(body, reasoning_effort="low"), body] if m.startswith("openai/gpt-oss") else [body]
        for b in variants:  # gpt-oss accepts reasoning_effort; if a model rejects it, retry without
            try:
                r = httpx.post("https://api.groq.com/openai/v1/chat/completions", headers={"Authorization": f"Bearer {key}"}, json=b, timeout=25.0)
            except Exception as e:
                return None, f"network: {type(e).__name__}"
            if r.status_code == 200:
                try:
                    text = r.json()["choices"][0]["message"]["content"]
                except Exception:
                    text = None
                if text:
                    _groq_working["m"] = m
                    return text, None
                last = f"{m}: empty answer"
                break
            last = f"{m}: {_err(r)}"
            if r.status_code in (401, 403, 429):
                return None, last
            if r.status_code != 400:
                break
    return None, last


def _claude(prompt: str, image: bytes | None = None):
    key = os.getenv("ANTHROPIC_API_KEY", "")
    content: list = [{"type": "text", "text": prompt}]
    if image:
        content.insert(0, {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                                       "data": base64.b64encode(image).decode()}})
    try:
        r = httpx.post("https://api.anthropic.com/v1/messages",
                       headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
                       json={"model": settings()["anthropic_model"], "max_tokens": 400, "messages": [{"role": "user", "content": content}]},
                       timeout=15.0)
    except Exception as e:
        return None, f"network: {type(e).__name__}"
    if r.status_code != 200:
        return None, _err(r)
    try:
        return r.json()["content"][0]["text"], None
    except Exception:
        return None, "unexpected response shape"


def _llm_call(prompt: str, image: bytes | None = None, want_json: bool = False) -> str | None:
    """One thin call to whichever LLM key is active. Returns text, or None on any problem."""
    name = llm_name()
    if name == "gemini":
        return _gemini(prompt, image, want_json)[0]
    if name == "groq":
        return _groq(prompt, image, want_json)[0]
    if name == "claude":
        return _claude(prompt, image)[0]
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
    names = {"te": "Telugu (natural spoken style)", "hi": "Hindi", "ta": "Tamil", "en": "English"}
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


def vision_extract(image_bytes: bytes):
    """Read a crop photo with a vision-capable LLM and return canonical fields plus a one-line note.
    The fields go through the same knowledge-base match as speech, so the photo never produces free-text advice."""
    if not llm_name() or not image_bytes:
        return None
    import understand as u  # late import: understand imports this module

    tags = sorted({t for e in u.KB for t in e["symptoms"]})
    prompt = (
        "This is a photo of a crop plant taken by a farmer. Describe only what is visible.\n"
        f"Allowed crops: {sorted(u.SYN['crops'])}\nAllowed symptom tags: {tags}\nAllowed plant parts: {sorted(u.SYN['parts'])}\n"
        'Reply with JSON only: {"crop": string|null, "symptoms": [tags], "parts": [parts], "note": "one short plain sentence of what is visibly wrong"}.\n'
        "Use only allowed values; if unsure leave null or empty. No pesticide names, no doses, no diagnosis certainty."
    )
    text = _llm_call(prompt, image=image_bytes, want_json=True)
    if not text:
        return None
    try:
        return json.loads(re.search(r"\{.*\}", text, re.S).group(0))
    except Exception:
        return None


# ------------------------------------------------------------------ chat helpers (Gemini multi-turn, live field data)

def gemini_generate(contents: list, system: str | None = None, want_json: bool = False, max_tokens: int = 3072):
    """Multi-turn Gemini call with an optional system instruction. Returns (text, error)."""
    key = os.getenv("GEMINI_API_KEY", "")
    body: dict = {"contents": contents, "generationConfig": {"temperature": 0.3, "maxOutputTokens": max_tokens}}
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}
    if want_json:
        body["generationConfig"]["responseMimeType"] = "application/json"
    models = []
    for m in [_gemini_working.get("m"), settings()["gemini_model"], *GEMINI_FALLBACKS]:
        if m and m not in models:
            models.append(m)
    last = "no model tried"
    for m in models:
        try:
            r = httpx.post(f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent",
                           headers={"x-goog-api-key": key}, json=body, timeout=40.0)
        except Exception as e:
            return None, f"network: {type(e).__name__}"
        if r.status_code == 200:
            try:
                _gemini_working["m"] = m
                return r.json()["candidates"][0]["content"]["parts"][0]["text"], None
            except Exception:
                last = "unexpected response shape"
                continue
        last = f"{m}: {_err(r)}"
        if r.status_code in (401, 403, 429) or "API key not valid" in r.text:
            return None, last
    return None, last


_fw_cache: dict = {}


def field_weather(lat: float, lon: float) -> dict:
    """Live field conditions from Open-Meteo (no key): air, soil moisture and temperature, evapotranspiration, rain."""
    key = (round(lat, 2), round(lon, 2))
    hit = _fw_cache.get(key)
    if hit and time.time() - hit[0] < 1200:
        return hit[1]
    try:
        r = httpx.get(
            "https://api.open-meteo.com/v1/forecast",
            params={"latitude": lat, "longitude": lon,
                    "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation",
                    "hourly": "soil_moisture_0_to_7cm,soil_temperature_0cm",
                    "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration",
                    "past_days": 3, "forecast_days": 4, "timezone": "auto"},
            timeout=6.0,
        )
        r.raise_for_status()
        d = r.json()
        cur = d["current"]
        hour = cur["time"][:13]
        idx = next((i for i, t in enumerate(d["hourly"]["time"]) if t.startswith(hour)), None)

        def at(name):
            arr = d["hourly"].get(name) or []
            return arr[idx] if idx is not None and idx < len(arr) else None

        dly = d["daily"]
        rain = [x or 0.0 for x in dly["precipitation_sum"]]
        et0 = [x or 0.0 for x in dly["et0_fao_evapotranspiration"]]
        out = {
            "ok": True, "temp_c": cur["temperature_2m"], "humidity": cur["relative_humidity_2m"], "wind_kmh": cur["wind_speed_10m"],
            "soil_moisture": at("soil_moisture_0_to_7cm"), "soil_temp_c": at("soil_temperature_0cm"),
            "elevation_m": d.get("elevation"), "rain_past_mm": round(sum(rain[0:3]), 1), "rain_next_mm": round(sum(rain[4:7]), 1),
            "tmax_next": round(max(dly["temperature_2m_max"][4:7]), 1), "tmin_next": round(min(dly["temperature_2m_min"][4:7]), 1),
            "et0_next_mm": round(sum(et0[4:7]), 1), "timezone": d.get("timezone"),
        }
    except Exception as e:
        out = {"ok": False, "error": type(e).__name__}
    _fw_cache[key] = (time.time(), out)
    return out


# ------------------------------------------------------------------ Sarvam voice (optional)

def _sarvam_headers():
    return {"api-subscription-key": os.getenv("SARVAM_API_KEY", "")}


def sarvam_stt_call(audio: bytes, content_type: str):
    """Returns (result, error). Auto-detects the language so a farmer may speak any supported Indian language."""
    s = settings()
    # Sarvam rejects content types that carry a codec suffix ("audio/webm;codecs=opus"): send the bare type
    content_type = (content_type or "audio/webm").split(";")[0].strip() or "audio/webm"
    data = {"model": s["sarvam_stt_model"], "language_code": "unknown"}
    if s["sarvam_stt_model"].startswith("saaras"):
        data["mode"] = s["sarvam_stt_mode"]  # transcribe | codemix | verbatim | translit | translate
    try:
        r = httpx.post("https://api.sarvam.ai/speech-to-text", headers=_sarvam_headers(),
                       files={"file": ("speech.webm", audio, content_type or "audio/webm")}, data=data, timeout=25.0)
    except Exception as e:
        return None, f"network: {type(e).__name__}"
    if r.status_code != 200:
        return None, _err(r)
    d = r.json()
    return {"transcript": d.get("transcript", ""), "language_code": d.get("language_code")}, None


def sarvam_stt(audio: bytes, content_type: str):
    if not os.getenv("SARVAM_API_KEY"):
        return None
    return sarvam_stt_call(audio, content_type)[0]


def _speaker_for(lang_code: str) -> str:
    s = settings()
    return {"te": s["sarvam_speaker_te"], "hi": s["sarvam_speaker_hi"], "ta": s["sarvam_speaker_ta"],
            "en": s["sarvam_speaker_en"]}.get(lang_code[:2], "")


def sarvam_tts_call(text: str, lang_code: str, pace: float = 1.0):
    """Returns (result, error). Tries the configured model + per-language persona, then bulbul:v3 as a safety net.
    Sarvam's current field is `language_code`; if the API rejects it we retry with the older `target_language_code`."""
    s = settings()
    attempts = [(s["sarvam_tts_model"], _speaker_for(lang_code))]
    if s["sarvam_tts_model"] != "bulbul:v3":
        attempts.append(("bulbul:v3", "priya"))
    last = "no attempt"
    for model, speaker in attempts:
        for lang_field in ("language_code", "target_language_code"):
            body = {"text": text[:2500], lang_field: lang_code, "model": model, "pace": max(0.5, min(2.0, pace)),
                    "speech_sample_rate": 22050, "output_audio_codec": "wav"}
            if speaker:
                body["speaker"] = speaker
            try:
                r = httpx.post("https://api.sarvam.ai/text-to-speech", headers=_sarvam_headers(), json=body, timeout=25.0)
            except Exception as e:
                return None, f"network: {type(e).__name__}"
            if r.status_code == 200:
                try:
                    return {"audio": r.json()["audios"][0], "mime": "audio/wav", "model": model}, None
                except Exception:
                    last = "unexpected response shape"
                    continue
            last = _err(r)
            if r.status_code in (401, 403, 429):
                return None, last
            if r.status_code not in (400, 422):
                break
    return None, last


def sarvam_tts(text: str, lang_code: str, pace: float = 1.0):
    if not os.getenv("SARVAM_API_KEY"):
        return None
    return sarvam_tts_call(text, lang_code, pace)[0]


# ------------------------------------------------------------------ live key check

def _silent_wav() -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x00\x00" * 16000)  # one second of silence
    return buf.getvalue()


def check_providers() -> dict:
    """Test every configured key with one small live call. Never returns the keys."""
    s = settings()
    out: dict = {}

    def row(configured, fn, model, hint):
        if not configured:
            return {"configured": False, "ok": None, "model": model, "detail": hint}
        t0 = time.time()
        ok, detail = fn()
        return {"configured": True, "ok": ok, "model": model, "detail": detail, "ms": int((time.time() - t0) * 1000)}

    def sarvam_stt_test():
        res, err = sarvam_stt_call(_silent_wav(), "audio/wav")
        return (res is not None), (err or "key accepted, model reachable")

    def sarvam_tts_test():
        res, err = sarvam_tts_call("నమస్కారం", "te-IN")
        return (res is not None), (err or f"voice generated with {res['model']}")

    def gemini_test():
        text, err = _gemini("Reply with the single word OK.")
        return bool(text), (err or f"answered with {_gemini_working.get('m', s['gemini_model'])}")

    def groq_test():
        text, err = _groq("Reply with the single word OK.")
        return bool(text), (err or f"answered with {_groq_working.get('m', s['groq_model'])}")

    def claude_test():
        text, err = _claude("Reply with the single word OK.")
        return bool(text), (err or "key accepted, model reachable")

    sarvam = bool(os.getenv("SARVAM_API_KEY"))
    out["sarvam_stt"] = row(sarvam, sarvam_stt_test, s["sarvam_stt_model"], "SARVAM_API_KEY not set: browser speech recognition is used")
    out["sarvam_tts"] = row(sarvam, sarvam_tts_test, s["sarvam_tts_model"], "SARVAM_API_KEY not set: browser voices are used")
    out["gemini"] = row(bool(os.getenv("GEMINI_API_KEY")), gemini_test, s["gemini_model"], "GEMINI_API_KEY not set")
    out["groq"] = row(bool(os.getenv("GROQ_API_KEY")), groq_test, s["groq_model"], "GROQ_API_KEY not set")
    out["anthropic"] = row(bool(os.getenv("ANTHROPIC_API_KEY")), claude_test, s["anthropic_model"], "ANTHROPIC_API_KEY not set")
    w = get_weather(DEFAULT_LAT, DEFAULT_LON)
    out["open_meteo"] = {"configured": True, "ok": w["ok"], "model": "forecast", "detail": "reachable" if w["ok"] else w.get("error", "unreachable")}
    out["active"] = {"llm": llm_name(), "stt": "sarvam" if sarvam else "browser", "tts": "sarvam" if sarvam else "browser"}
    return out
