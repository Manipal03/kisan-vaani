"""Understanding: transcript -> fields -> knowledge-base match -> decision.

Keyless by default (rules + synonym map). If an LLM key is set, providers.llm_extract adds
extra fields, but the answer ALWAYS comes from kb.json: the LLM can only pick canonical
terms, it can never write advice.
"""
import json
import re
import unicodedata
from pathlib import Path

import providers

DATA = Path(__file__).parent / "data"
KB = json.loads((DATA / "kb.json").read_text(encoding="utf-8"))["entries"]
SYN = json.loads((DATA / "synonyms.json").read_text(encoding="utf-8"))

LANGS = ("te", "hi", "ta", "en")
MAX_QUESTIONS = 3
MATCH_THRESHOLD = 0.6
FRUITLIKE = {"fruit", "pod", "boll"}
WET_MM = 5.0  # mm of rain in 3 days that we call "wet"

# ---------------------------------------------------------------- text helpers

_PUNCT = re.compile(r"[.,;:!?\"'()\[\]{}।|/\\\-–—…_]")


def norm(text: str) -> str:
    text = unicodedata.normalize("NFC", text or "").lower()
    return re.sub(r"\s+", " ", _PUNCT.sub(" ", text)).strip()


def _is_latin(phrase: str) -> bool:
    return all(c.isascii() for c in phrase)


def find_phrases(text: str, index):
    """index: list of (phrase, payload). Longest phrase first; matched spans are masked so a
    short phrase can't match inside a longer one. Returns [(position, phrase, payload)]."""
    chars = list(" " + text + " ")
    found = []
    for phrase, payload in index:
        if not phrase:
            continue
        start = 0
        while True:
            s = "".join(chars)
            pos = s.find(phrase, start)
            if pos < 0:
                break
            end = pos + len(phrase)
            if _is_latin(phrase):
                before = s[pos - 1] if pos > 0 else " "
                after = s[end] if end < len(s) else " "
                if before.isalnum() or after.isalnum():
                    start = pos + 1
                    continue
            found.append((pos, phrase, payload))
            for i in range(pos, end):
                chars[i] = "\x00"
            start = end
    found.sort(key=lambda x: x[0])
    return found


def _index(mapping_items):
    idx = []
    for payload, words in mapping_items:
        for w in words:
            idx.append((norm(w), payload))
    idx.sort(key=lambda x: -len(x[0]))
    return idx


CROP_IDX = _index(SYN["crops"].items())
UNSUP_IDX = _index(SYN["unsupported_crops"].items())
PART_IDX = _index(SYN["parts"].items())
RAIN_IDX = _index([("rain", SYN["rain"])])
SPREAD_IDX = _index(SYN["spread"].items())
DOSE_IDX = _index([("dose", SYN["intents"]["dose"])])
SPRAY_IDX = _index([("spray", SYN["intents"]["spray"])])
FARM_IDX = _index([("farm", SYN["farm_words"])])
ONSET_IDX = _index(SYN["onset_words"].items())

_sym_items = []
for _row in SYN["symptoms"]:
    for _w in _row["words"]:
        _sym_items.append((norm(_w), (tuple(_row["tags"]), bool(_row.get("uncertain")))))
SYMPTOM_IDX = sorted(_sym_items, key=lambda x: -len(x[0]))

SCRIPTS = [
    (0x0C00, 0x0C7F, "te"), (0x0900, 0x097F, "hi"), (0x0B80, 0x0BFF, "ta"),
    (0x0C80, 0x0CFF, "kn"), (0x0D00, 0x0D7F, "ml"), (0x0980, 0x09FF, "bn"),
    (0x0A80, 0x0AFF, "gu"), (0x0A00, 0x0A7F, "pa"), (0x0B00, 0x0B7F, "or"),
]
LANG_NAMES = {"kn": "Kannada", "ml": "Malayalam", "bn": "Bengali", "gu": "Gujarati", "pa": "Punjabi", "or": "Odia"}


def detect_script(text: str):
    counts = {}
    for c in text:
        o = ord(c)
        for lo, hi, code in SCRIPTS:
            if lo <= o <= hi:
                counts[code] = counts.get(code, 0) + 1
    if not counts:
        return None
    return max(counts, key=counts.get)


# ---------------------------------------------------------------- extraction

def empty_fields():
    return {"crop": None, "symptoms": [], "parts": [], "onset": None, "rain_mentioned": False,
            "spread": None, "spray": False, "dose": False, "detail_asked": False}


def extract(text: str) -> dict:
    """Rule-based extraction from one utterance. Returns only what this utterance contains."""
    t = norm(text)
    out = empty_fields()
    out["uncertain"] = []  # [{tag, word}]
    out["farm_word"] = False
    out["unsupported_crop"] = None

    crops = find_phrases(t, CROP_IDX)
    if crops:
        out["crop"] = crops[0][2]
    else:
        unsup = find_phrases(t, UNSUP_IDX)
        if unsup:
            out["unsupported_crop"] = unsup[0][2]

    for _, word, (tags, uncertain) in find_phrases(t, SYMPTOM_IDX):
        for tag in tags:
            if tag not in out["symptoms"]:
                out["symptoms"].append(tag)
        if uncertain:
            out["uncertain"].append({"tag": tags[0], "word": word})

    for _, _, part in find_phrases(t, PART_IDX):
        if part not in out["parts"]:
            out["parts"].append(part)

    if find_phrases(t, RAIN_IDX):
        out["rain_mentioned"] = True
        out["onset"] = "after rain"
    m = re.search(r"(\d+)\s*(days?|din|రోజు|दिन|நாள்|நாட்)", t)
    if m and not out["onset"]:
        out["onset"] = f"{m.group(1)} days"
    if not out["onset"]:
        on = find_phrases(t, ONSET_IDX)
        if on:
            out["onset"] = on[0][2]

    spread = find_phrases(t, SPREAD_IDX)
    if spread:
        out["spread"] = spread[0][2]
    out["dose"] = bool(find_phrases(t, DOSE_IDX)) or bool(re.search(r"\d+\s*(ml|gm|g|kg|litre|liter|లీటర్|లీటరు|मिली|லிட்டர்)\b", t))
    out["spray"] = bool(find_phrases(t, SPRAY_IDX))
    out["farm_word"] = bool(find_phrases(t, FARM_IDX))
    return out


def merge(prev: dict, new: dict) -> dict:
    f = empty_fields()
    f.update({k: prev.get(k, f[k]) for k in f})
    if new.get("crop"):
        f["crop"] = new["crop"]
    for tag in new.get("symptoms", []):
        if tag not in f["symptoms"]:
            f["symptoms"].append(tag)
    for p in new.get("parts", []):
        if p not in f["parts"]:
            f["parts"].append(p)
    for k in ("onset", "spread"):
        if new.get(k):
            f[k] = new[k]
    f["rain_mentioned"] = bool(f["rain_mentioned"] or new.get("rain_mentioned"))
    f["spray"] = bool(f["spray"] or new.get("spray"))
    f["dose"] = bool(f["dose"] or new.get("dose"))
    return f


def apply_llm(fields: dict, llm: dict) -> list:
    """Merge LLM-extracted fields, but only canonical vocabulary is accepted."""
    notes = []
    crops = set(SYN["crops"])
    tags = set(SYN["labels"]["symptoms"]) | {t for e in KB for t in e["symptoms"]}
    if llm.get("crop") in crops and not fields["crop"]:
        fields["crop"] = llm["crop"]
        notes.append(f"crop={llm['crop']}")
    for t in llm.get("symptoms") or []:
        if t in tags and t not in fields["symptoms"]:
            fields["symptoms"].append(t)
            notes.append(f"symptom={t}")
    for p in llm.get("parts") or []:
        if p in SYN["parts"] and p not in fields["parts"]:
            fields["parts"].append(p)
            notes.append(f"part={p}")
    if llm.get("onset") and not fields["onset"]:
        fields["onset"] = str(llm["onset"])[:30]
    if llm.get("spread") in ("most", "few") and not fields["spread"]:
        fields["spread"] = llm["spread"]
    return notes


# ---------------------------------------------------------------- knowledge base match

def _expand(parts):
    s = set(parts)
    if s & FRUITLIKE:
        s |= FRUITLIKE
    return s


def score_entry(entry: dict, fields: dict, text_norm: str) -> float:
    generic = bool(entry.get("generic"))  # crop-agnostic advice, used when no crop-specific entry fits
    if fields["crop"] and entry["crop"] not in (fields["crop"], "any"):
        return 0.0
    crop_score = 1.0 if (fields["crop"] and entry["crop"] == fields["crop"]) else 0.5 if generic else 0.0
    user = fields["symptoms"]
    hits = [t for t in user if t in entry["symptoms"]]
    kw_hit = any(norm(k) and norm(k) in text_norm for k in entry.get("keywords", []))
    if kw_hit:
        sym = 1.0
    elif user and generic:
        sym = len(hits) / len(user)  # generic entries are broad, so one matching symptom is enough
    elif user:
        sym = (len(hits) / len(user)) * min(1.0, len(hits) / 2)
    else:
        sym = 0.0
    if fields["parts"]:
        part = 1.0 if _expand(fields["parts"]) & _expand(entry["plant_part"]) else 0.0
    else:
        part = 0.5
    return round(0.3 * crop_score + 0.5 * sym + 0.2 * part, 3)


def match_kb(fields: dict, text_norm: str):
    scored = [{"id": e["id"], "crop": e["crop"], "generic": bool(e.get("generic")),
               "score": score_entry(e, fields, text_norm)} for e in KB]
    specific = [r for r in scored if not r["generic"]]
    # Crop-specific entries first. Generic ("any crop") advice is used only when the crop has no good
    # specific match, or when the crop is not known yet.
    use_specific = bool(fields["crop"]) and max((r["score"] for r in specific), default=0) >= MATCH_THRESHOLD
    pool = specific if use_specific else [r for r in scored if r["generic"] or fields["crop"]]
    return sorted(pool, key=lambda x: (-x["score"], x["generic"]))


def get_entry(entry_id: str) -> dict:
    return next(e for e in KB if e["id"] == entry_id)


# ---------------------------------------------------------------- labels

SYMPTOM_PRIORITY = ["leaf_curl_up", "leaf_curl", "brown_spots", "ring_halo", "water_soaked", "white_mold", "whitefly", "thrips",
                    "hopper", "pink_worm", "fruit_hole", "whorl_damage", "sudden_wilt", "wilting", "fruit_rot_bottom", "sunken_spots",
                    "blast_spot", "sheath_lesion", "dead_heart", "white_ear", "burnt_patches", "leaf_holes", "crinkled_stunted",
                    "yellowing", "early_leaf_drop", "caterpillar", "spots"]


def symptom_label(tags, lang: str, limit=2) -> str:
    labels = SYN["labels"]["symptoms"]
    ordered = [t for t in SYMPTOM_PRIORITY if t in tags and t in labels]
    if "brown_spots" in ordered and "spots" in ordered:
        ordered.remove("spots")
    if "leaf_curl_up" in ordered and "leaf_curl" in ordered:
        ordered.remove("leaf_curl")
    return ", ".join(labels[t][lang] for t in ordered[:limit])


def crop_label(crop, lang: str) -> str:
    return SYN["labels"]["crops"][crop][lang] if crop else ""


# ---------------------------------------------------------------- the decision

def _band(conf):
    if conf is None or conf <= 0:
        return "unknown"
    if conf < 0.7:
        return "retry"
    if conf < 0.8:
        return "confirm"
    return "ok"


def understand(req: dict) -> dict:
    """req: transcript, confidence, lang, context{fields, asked, noise_fails, confirmed},
    lat, lon, stt_lang. Stateless: the frontend keeps the context between turns."""
    transcript = (req.get("transcript") or "").strip()
    conf = req.get("confidence")
    lang = req.get("lang") if req.get("lang") in LANGS else "te"
    ctx = req.get("context") or {}
    asked = int(ctx.get("asked", 0))
    noise_fails = int(ctx.get("noise_fails", 0))
    confirmed = bool(ctx.get("confirmed"))
    prev = ctx.get("fields") or empty_fields()
    trace = []

    def result(action, prompt=None, **kw):
        base = {"action": action, "prompt": prompt, "lang": lang, "fields": fields_out, "labels": labels(),
                "asked": asked, "noise_fails": noise_fails, "trace": trace, "detected_lang": detected,
                "text": (str(ctx.get("text") or "") + " " + transcript).strip()}
        base.update(kw)
        return base

    detected = None
    fields_out = prev
    labels = lambda: {"crop": crop_label(fields_out.get("crop"), lang), "symptom": symptom_label(fields_out.get("symptoms", []), lang)}

    # 1. transcript + confidence band
    band = _band(conf) if transcript or conf else "unknown"
    if confirmed and not transcript:
        trace.append({"step": "Transcript", "detail": "Farmer confirmed what was understood (yes)."})
    elif not transcript and req.get("photo_fields"):
        trace.append({"step": "Transcript", "detail": "No speech this turn: the farmer sent a photo."})
    else:
        conf_txt = "unknown (browser gave 0)" if band == "unknown" else f"{conf:.2f}"
        trace.append({"step": "Transcript", "detail": f"\"{transcript}\" (confidence {conf_txt}, band: {band})"})

    if band == "retry" and not confirmed and req.get("strict_noise") is False and transcript:
        # Real microphone, low browser confidence: if we can still recognise a crop or symptom, read it back
        # for confirmation instead of rejecting the audio. Demo input keeps the strict rule (< 0.7 = retry).
        probe = extract(transcript)
        if probe["crop"] or probe["symptoms"]:
            trace.append({"step": "Confidence", "detail": f"{conf:.2f} is low, but a crop or symptom was recognised: confirm instead of retry."})
            band = "confirm"
    if band == "retry" and not confirmed:
        noise_fails += 1
        if noise_fails == 1:
            trace.append({"step": "Decision", "detail": "Confidence < 0.7: too noisy. Ask to retry (attempt 1)."})
            return result("retry", "noise_retry")
        fields_out = merge(prev, extract(transcript)) if transcript else prev  # so the officer can see the crop
        trace.append({"step": "Decision", "detail": "Second noisy attempt. Offer photo-only mode or an extension officer."})
        return result("noise_offer", "noise_second", escalate_reason="noise")

    # 2. language check
    stt_lang = (req.get("stt_lang") or "").lower()[:2]
    script = detect_script(transcript)
    if (stt_lang and stt_lang not in ("te", "hi", "ta", "en", "un")) or (script and script not in ("te", "hi", "ta")):
        bad = LANG_NAMES.get(script or stt_lang, "another language")
        trace.append({"step": "Language", "detail": f"Detected {bad}, which is not supported yet. Offer Telugu, Hindi, Tamil or an officer."})
        return result("unsupported_lang", "unsupported_lang", escalate_reason="unsupported_language")
    if script in ("te", "hi", "ta") and script != lang:
        detected = script
        lang = script
        trace.append({"step": "Language", "detail": f"Script looks like {script}; replying in {script}."})

    # 3. extraction (+ optional LLM) and merge with what was said before
    new = extract(transcript) if transcript else empty_fields() | {"uncertain": [], "farm_word": False, "unsupported_crop": None}
    fields = merge(prev, new)
    understanding = "rules"
    if req.get("photo_fields"):
        notes = apply_llm(fields, req["photo_fields"])
        trace.append({"step": "Photo analysis", "detail": "The vision model saw: " + (", ".join(notes) or "nothing it could map to the knowledge base") + " (canonical terms only)."})
    if transcript:
        llm = providers.llm_extract(transcript, lang)
        if llm:
            notes = apply_llm(fields, llm)
            understanding = "rules + " + llm.get("_provider", "llm")
            if notes:
                trace.append({"step": "LLM extraction", "detail": "Added: " + ", ".join(notes) + " (canonical terms only)."})
    fields_out = fields
    acc_text = (str(ctx.get("text") or "") + " " + transcript).strip()
    text_norm = norm(acc_text)
    trace.append({"step": f"Extracted fields ({understanding})", "detail":
                  f"crop={fields['crop'] or '?'} | symptoms={', '.join(fields['symptoms']) or '?'} | part={', '.join(fields['parts']) or '?'} | "
                  f"onset={fields['onset'] or '?'} | spread={fields['spread'] or '?'} | rain mentioned={'yes' if fields['rain_mentioned'] else 'no'}"})

    # 4. unsupported crop, dose question, off-topic
    if new.get("unsupported_crop") and not fields["crop"]:
        trace.append({"step": "Decision", "detail": f"Crop '{new['unsupported_crop']}' is not in the knowledge base. Say so kindly, offer officer."})
        return result("unsupported_crop", "unsupported_crop", escalate_reason="unsupported_crop")
    if fields["dose"]:
        trace.append({"step": "Decision", "detail": "Farmer asked for a pesticide dose or mixing ratio. Safety rule: never give doses. Say follow the label, wear gloves, offer officer."})
        return result("escalate", "dose_safety", escalate_reason="dose_question")
    nothing_new = not (new["crop"] or new["symptoms"] or new["parts"] or new["spread"] or new["rain_mentioned"] or new["spray"])
    if transcript and nothing_new and not new["farm_word"]:
        had_before = bool(prev.get("crop") or prev.get("symptoms"))
        if had_before:
            trace.append({"step": "Decision", "detail": "Could not find anything new in this answer. Ask again."})
            return result("unclear", "tell_again")
        trace.append({"step": "Decision", "detail": "No crop, symptom or farm word found: off-topic. Politely say I only help with crop problems."})
        return result("offtopic", "off_topic")

    # 5. knowledge-base scoring
    ranked = match_kb(fields, text_norm)
    top = ranked[0]
    cand = ", ".join(f"{r['id']} {r['score']:.2f}" for r in ranked[:3])
    trace.append({"step": "KB match", "detail": f"Top candidates: {cand}"})

    # 6. widespread damage always goes to a human
    if fields["spread"] == "most":
        trace.append({"step": "Decision", "detail": "Most of the field is affected. Escalate to an officer."})
        return result("escalate", "widespread", escalate_reason="widespread", match=_match(top))

    # 7. confirmations and follow-ups, at most 3 questions in total
    if asked < MAX_QUESTIONS and not confirmed:
        if new["uncertain"] and transcript:
            tag = new["uncertain"][0]["tag"]
            asked += 1
            trace.append({"step": "Decision", "detail": f"Synonym '{new['uncertain'][0]['word']}' is a dialect/uncertain hit ({tag}). Confirm aloud (question {asked}/{MAX_QUESTIONS})."})
            lab = SYN["labels"]["symptoms"].get(tag, {}).get(lang, "")
            return result("confirm", "confirm_dialect", confirm_kind="dialect", labels={"crop": crop_label(fields["crop"], lang), "symptom": lab})
        weak_known = band == "confirm"
        weak_unknown = band == "unknown" and top["score"] < 0.75 and asked == 0
        if (weak_known or weak_unknown) and (fields["crop"] or fields["symptoms"]) and transcript:
            asked += 1
            why = "confidence 0.7-0.8" if weak_known else f"confidence unknown and KB match {top['score']:.2f} < 0.75"
            trace.append({"step": "Decision", "detail": f"Echo back and confirm ({why}), question {asked}/{MAX_QUESTIONS}."})
            return result("confirm", "confirm_echo", confirm_kind="echo")

    if asked < MAX_QUESTIONS:
        q = _next_question(fields, ranked)
        if q:
            asked += 1
            if q == "ask_detail":
                fields["detail_asked"] = True
            trace.append({"step": "Decision", "detail": f"Missing information, asking one short question ({q}), question {asked}/{MAX_QUESTIONS}."})
            return result("ask", q)

    # 8. final: answer from the KB, or escalate
    if top["score"] < MATCH_THRESHOLD and not fields["crop"]:
        trace.append({"step": "Decision", "detail": "Crop still unknown after the question limit. Escalate to an officer."})
        return result("escalate", "not_sure", escalate_reason="crop_unknown")
    if top["score"] < MATCH_THRESHOLD:
        trace.append({"step": "Decision", "detail": f"Best match {top['score']:.2f} < {MATCH_THRESHOLD}. Say 'I am not sure' and offer an officer."})
        return result("escalate", "not_sure", escalate_reason="low_match", match=_match(top))

    entry = get_entry(top["id"])
    lat = req.get("lat") if req.get("lat") is not None else providers.DEFAULT_LAT
    lon = req.get("lon") if req.get("lon") is not None else providers.DEFAULT_LON
    weather = providers.get_weather(lat, lon)
    if weather["ok"]:
        trace.append({"step": "Weather (Open-Meteo)", "detail": f"Rain past 3 days: {weather['past_mm']} mm, next 3 days: {weather['next_mm']} mm at {lat:.2f}, {lon:.2f}."})
    else:
        trace.append({"step": "Weather (Open-Meteo)", "detail": "Weather not available (offline or blocked). Using only what the farmer said about rain."})
    past_wet = (weather["ok"] and weather["past_mm"] >= WET_MM) or fields["rain_mentioned"]
    next_wet = weather["ok"] and weather["next_mm"] >= WET_MM
    rain_key = None
    if entry.get("rain_matters"):
        rain_key = "rain_both" if past_wet and next_wet else "rain_past" if past_wet else "rain_next" if next_wet else None
    r = entry["reply"][lang]
    sym_labels = SYN["labels"]["symptoms"]
    matched = [sym_labels[t][lang] for t in SYMPTOM_PRIORITY if t in fields["symptoms"] and t in entry["symptoms"] and t in sym_labels]
    if "brown_spots" in fields["symptoms"] and "spots" in fields["symptoms"] and len(matched) > 1:
        matched = [m for m in matched if m != sym_labels["spots"][lang]]  # "brown spots" already says it
    trace.append({"step": "Decision", "detail": f"Match {top['score']:.2f} >= {MATCH_THRESHOLD}: answer from KB entry '{entry['id']}' ({entry['source']})."
                  + (" No crop-specific entry fits, so this is general advice for any crop." if entry.get("generic") else "")
                  + (f" Rain context added: {rain_key}." if rain_key else "")
                  + (" Spray question: added no-dose safety line." if fields["spray"] else "")})
    return result("answer", None, match=_match(top), weather=weather, reply={
        "problem": r["problem"], "today": r["today"], "avoid": r["avoid"], "rain_key": rain_key,
        "safety_key": "safety_spray" if fields["spray"] else None, "entry_id": entry["id"],
        "source": entry["source"], "score": top["score"], "crop": entry["crop"], "generic": bool(entry.get("generic")),
        "generic_key": "generic_note" if entry.get("generic") else None,
        "matched": matched[:4], "sure": "high" if top["score"] >= 0.85 else "mid",
        "crop_label": crop_label(fields["crop"], lang), "watch_entry": entry["id"],
    })


def _match(top):
    return {"entry_id": top["id"], "score": top["score"]}


def _next_question(fields: dict, ranked: list):
    if not fields["crop"]:
        return "ask_crop"
    missing = [k for k in ("symptoms", "parts", "onset") if not fields[k]]
    strong = bool(fields["symptoms"]) and ranked and ranked[0]["score"] >= 0.7  # clear enough, do not quiz the farmer
    if len(missing) >= 2 and not strong:
        return {"symptoms": "ask_symptom", "parts": "ask_part", "onset": "ask_onset"}[missing[0]]
    # two close candidates that differ only by spot type: ask one clarifying question
    if (len(ranked) > 1 and not fields.get("detail_asked") and ranked[0]["score"] >= MATCH_THRESHOLD
            and ranked[0]["score"] - ranked[1]["score"] < 0.08 and ranked[1]["crop"] == ranked[0]["crop"]
            and set(fields["symptoms"]) <= {"spots", "brown_spots"}):
        return "ask_detail"
    return None
