"""Context-aware farm chat (Gemini) and context extraction from uploaded documents.

Everything the farmer uploads (soil report, NDVI, farm details), the live field data (weather, soil moisture,
evapotranspiration) and the matching knowledge-base entries are put in front of the model on every turn.
The model must use only that context, never name pesticides or give doses, and escalate serious cases.
"""
import base64
import json
import re
from datetime import date

import providers
import understand as u

LANG_NAMES = {
    "te": "Telugu (natural, polite, spoken style)", "hi": "Hindi (simple spoken style)",
    "ta": "Tamil (simple spoken style)", "en": "English (simple Indian English)",
}

SYSTEM = """You are Kisan Vaani's farm assistant for smallholder farmers in India. You chat with one farmer about their own farm.

RULES
1. Use ONLY the FARM CONTEXT, LIVE FIELD DATA and KNOWLEDGE HINTS below, plus basic agronomy common sense. Tie every suggestion to a number or fact from them (for example "your soil pH is 5.8, which is acidic for tomato"). If a fact you need is missing, say exactly what is missing and tell the farmer to type /upload to add it.
2. NEVER name pesticide, fungicide, insecticide or herbicide products or active ingredients. NEVER give doses, mixing ratios or spray schedules. For any chemical question say: follow the product label, wear gloves and a mask, and ask the local agriculture shop or the KVK / extension officer.
3. General reference ranges (say they are general): soil pH 6.0 to 7.5 suits most crops, below 5.5 is strongly acidic, above 8.0 is alkaline. NDVI below 0.2 means bare or stressed, 0.2 to 0.4 sparse, 0.4 to 0.6 moderate, above 0.6 dense and healthy (depends on the crop stage). Soil moisture (m3/m3) below 0.15 is dry for most soils, 0.25 to 0.40 is moist. Compare evapotranspiration with expected rain when talking about irrigation.
4. If something looks serious (most of the field affected, fast spreading wilt, any poisoning or health problem), tell the farmer to contact the extension officer now.
5. These are demo-level suggestions, not guarantees. Do not invent data.
6. STYLE: reply in {lang}. Simple short sentences that sound natural when read aloud. 3 to 6 sentences or up to 5 short lines starting with "- ". No headings, no tables, no markdown bold.
7. OUTPUT: JSON only, exactly {"reply": "...", "followups": ["...", "...", "..."], "used": ["...", "..."]}. followups are 2 or 3 short questions the farmer might ask next, in the same language. used lists the short context facts you relied on, in English, like "soil pH 5.8" or "rain next 3 days 14 mm".
"""


def _clean_json(text: str):
    if not text:
        return None
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.M).strip()
    m = re.search(r"\{.*\}", text, re.S)
    try:
        return json.loads(m.group(0)) if m else None
    except Exception:
        return None


def _fmt(v):
    return "" if v in (None, "") else str(v)


def context_lines(ctx: dict) -> list:
    p = (ctx or {}).get("profile") or {}
    soil = p.get("soil") or {}
    nd = p.get("ndvi") or {}
    lines = []

    def add(label, val, unit=""):
        if val not in (None, "", []):
            lines.append(f"- {label}: {val}{unit}")

    add("Farm name", p.get("farmName"))
    add("Place", p.get("location_name"))
    add("Crop", p.get("crop"))
    add("Variety", p.get("variety"))
    add("Area", p.get("area_acres"), " acres")
    add("Sowing date", p.get("sowing_date"))
    add("Irrigation", p.get("irrigation"))
    add("Soil pH", soil.get("ph"))
    add("Soil nitrogen (N)", soil.get("nitrogen"))
    add("Soil phosphorus (P)", soil.get("phosphorus"))
    add("Soil potassium (K)", soil.get("potassium"))
    add("Soil organic carbon", soil.get("organic_carbon"))
    add("Soil EC", soil.get("ec"))
    add("Soil texture", soil.get("texture"))
    if nd.get("value") not in (None, ""):
        add("NDVI (latest)", f"{nd.get('value')}" + (f" on {nd['date']}" if nd.get("date") else ""))
    series = nd.get("series") or []
    if series:
        add("NDVI trend", "; ".join(f"{s.get('date')}: {s.get('value')}" for s in series[-8:]))
    add("Farmer notes", p.get("notes"))
    for d in ((ctx or {}).get("docs") or [])[-5:]:
        add(f"Uploaded document '{d.get('name', '')}'", d.get("summary"))
    return lines


def live_lines(fw: dict, lat, lon, is_default: bool) -> list:
    where = "Warangal, Telangana (default)" if is_default else f"{lat:.3f}, {lon:.3f}"
    lines = [f"- Location used: {where}"]
    if not fw.get("ok"):
        return lines + ["- Live weather: not available right now"]
    lines += [
        f"- Now: {fw['temp_c']} C, humidity {fw['humidity']}%, wind {fw['wind_kmh']} km/h",
        f"- Rain: last 3 days {fw['rain_past_mm']} mm, next 3 days {fw['rain_next_mm']} mm",
        f"- Next 3 days max temperature {fw['tmax_next']} C, min {fw['tmin_next']} C",
        f"- Evapotranspiration next 3 days: {fw['et0_next_mm']} mm (water the crop will lose)",
    ]
    if fw.get("soil_moisture") is not None:
        lines.append(f"- Soil moisture (top 7 cm, modelled): {fw['soil_moisture']} m3/m3, soil temperature {fw.get('soil_temp_c')} C")
    if fw.get("elevation_m") is not None:
        lines.append(f"- Elevation: {fw['elevation_m']} m")
    return lines


def kb_hints(text: str, profile_crop) -> list:
    """Knowledge-base entries that match what the farmer just described (demo data)."""
    f = u.merge(u.empty_fields(), u.extract(text))
    if not f["crop"] and profile_crop:
        crop_key = str(profile_crop).strip().lower()
        if crop_key in u.SYN["crops"]:
            f["crop"] = crop_key
    if not f["symptoms"]:
        return []
    out = []
    for r in u.match_kb(f, u.norm(text))[:2]:
        if r["score"] >= 0.5:
            e = u.get_entry(r["id"])
            en = e["reply"]["en"]
            out.append(f"- {e['crop']} / {e['id']} (match {r['score']:.2f}, {e['source']}): {en['problem']} {en['today']} {en['avoid']}")
    return out


def chat_reply(req: dict) -> dict:
    if not providers.llm_name():
        return {"available": False, "reply": "", "followups": [], "used": []}
    lang = req.get("lang") if req.get("lang") in LANG_NAMES else "en"
    msgs = [m for m in (req.get("messages") or []) if m.get("text")][-14:]
    last = msgs[-1]["text"] if msgs else ""
    ctx = req.get("context") or {}
    lat, lon = req.get("lat"), req.get("lon")
    is_default = lat is None or lon is None
    lat = providers.DEFAULT_LAT if lat is None else lat
    lon = providers.DEFAULT_LON if lon is None else lon
    fw = providers.field_weather(lat, lon)

    ctx_block = "FARM CONTEXT (provided by the farmer):\n" + ("\n".join(context_lines(ctx)) or "- nothing uploaded yet") + \
        "\n\nLIVE FIELD DATA (Open-Meteo, keyless):\n" + "\n".join(live_lines(fw, lat, lon, is_default))
    hints = kb_hints(last, (ctx.get("profile") or {}).get("crop"))
    if hints:
        ctx_block += "\n\nKNOWLEDGE HINTS (demo knowledge base, safe advice only):\n" + "\n".join(hints)
    system = SYSTEM.replace("{lang}", LANG_NAMES[lang]) + "\n\n" + ctx_block

    images = []
    for data_url in (req.get("images") or [])[:3]:
        m = re.match(r"data:(image/[a-z+.-]+);base64,(.+)$", data_url or "", re.S)
        if m:
            images.append((m.group(1), m.group(2)))

    # Gemini takes real multi-turn history and images; other keys get a flattened prompt (providers._llm_call)
    if providers.llm_name() == "gemini":
        contents = []
        for i, m in enumerate(msgs):
            parts = [{"text": m["text"]}]
            if i == len(msgs) - 1 and m.get("role") == "user":
                parts += [{"inline_data": {"mime_type": mt, "data": b64}} for mt, b64 in images]
            contents.append({"role": "user" if m.get("role") == "user" else "model", "parts": parts})
        if not contents or contents[0]["role"] != "user":
            contents.insert(0, {"role": "user", "parts": [{"text": "Hello"}]})
        text, err = providers.gemini_generate(contents, system=system, want_json=True)
    else:
        convo = "\n".join(f"{'Farmer' if m.get('role') == 'user' else 'Assistant'}: {m['text']}" for m in msgs)
        img = base64.b64decode(images[0][1]) if images else None
        text, err = providers._llm_call(system + "\n\nCONVERSATION:\n" + convo + "\n\nWrite the JSON now.", image=img, want_json=True), None
    data = _clean_json(text or "")
    if not data or not data.get("reply"):
        if text and not err and not text.strip().startswith("{"):
            data = {"reply": text.strip(), "followups": [], "used": []}
        else:
            return {"available": True, "error": err or "The model did not return an answer. Try again.", "reply": "", "followups": [], "used": []}
    return {
        "available": True, "reply": str(data["reply"]).strip(),
        "followups": [str(x) for x in (data.get("followups") or [])][:3],
        "used": [str(x) for x in (data.get("used") or [])][:8],
        "provider": providers.llm_name(), "weather_ok": bool(fw.get("ok")),
    }


EXTRACT_PROMPT = """You read a document, photo or data file a farmer uploaded (soil test report, NDVI or satellite values, farm details, field photo, notes).
Extract ONLY values that are clearly present. Reply with JSON only:
Today's date is {today}. If a date has no year, assume the current year.
{"doc_type": "soil_report|ndvi|farm_details|field_photo|other",
 "summary": "one or two plain sentences saying what this document shows",
 "profile": {"crop": string|null, "variety": string|null, "area_acres": number|null, "sowing_date": "YYYY-MM-DD"|null,
             "irrigation": string|null, "location_name": string|null, "notes": string|null,
             "soil": {"ph": number|null, "nitrogen": string|null, "phosphorus": string|null, "potassium": string|null,
                      "organic_carbon": string|null, "ec": string|null, "texture": string|null},
             "ndvi": {"value": number|null, "date": "YYYY-MM-DD"|null, "series": [{"date": "YYYY-MM-DD", "value": number}]}}}
Use null for anything not present. Keep units inside the text values (for example "280 kg/ha" or "low"). Never invent numbers."""


def extract_context(data: bytes | None, mime: str, filename: str, text: str) -> dict:
    if not providers.llm_name():
        return {"available": False}
    is_img = (mime or "").startswith("image/")
    is_pdf = mime == "application/pdf" or (filename or "").lower().endswith(".pdf")
    prompt = EXTRACT_PROMPT.replace("{today}", date.today().isoformat())
    if text:
        prompt += "\n\nTEXT:\n" + text[:20000]
    elif data and not (is_img or is_pdf):
        prompt += "\n\nFILE CONTENT:\n" + data.decode("utf-8", errors="ignore")[:20000]
    raw = None
    if providers.llm_name() == "gemini":
        parts = [{"text": prompt}]
        if data and (is_img or is_pdf):
            parts.append({"inline_data": {"mime_type": "application/pdf" if is_pdf else mime, "data": base64.b64encode(data).decode()}})
        raw, _ = providers.gemini_generate([{"role": "user", "parts": parts}], want_json=True, max_tokens=2048)
    else:
        raw = providers._llm_call(prompt, image=data if (data and is_img) else None, want_json=True)
    out = _clean_json(raw or "")
    if not out:
        return {"available": True, "ok": False, "summary": "", "profile": {}, "doc_type": "other"}
    return {"available": True, "ok": True, "doc_type": out.get("doc_type", "other"), "summary": str(out.get("summary") or "")[:300],
            "profile": out.get("profile") or {}}
