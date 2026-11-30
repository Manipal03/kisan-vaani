"""Smoke test: python -m pytest   (or: python test_smoke.py)"""
from fastapi.testclient import TestClient

import providers
from main import app

# no network in tests: pretend the weather API is down
providers.get_weather = lambda lat, lon: {"ok": False, "past_mm": None, "next_mm": None, "source": "open-meteo"}

client = TestClient(app)


def ask(transcript, confidence=0.9, lang="te", context=None):
    r = client.post("/api/understand", json={"transcript": transcript, "confidence": confidence, "lang": lang, "context": context or {}})
    assert r.status_code == 200
    return r.json()


def test_health():
    d = client.get("/api/health").json()
    assert d["status"] == "ok" and d["kb_entries"] >= 27 and d["stt"] in ("browser", "sarvam")  # sarvam only when a key is set


def test_demo1_early_blight():
    d = ask("టమాటా ఆకుల మీద గోధుమ రంగు మచ్చలు, చుట్టూ పసుపు రింగులు, వర్షం తర్వాత వచ్చాయి")
    assert d["action"] == "answer" and d["reply"]["entry_id"] == "tomato_early_blight" and d["reply"]["rain_key"] == "rain_past"


def test_demo2_chilli_mixed_language_safety():
    d = ask("mirchi pantalo aakulu mudatha padutunnayi, chinna white purugulu unnayi, spray cheyyala?")
    assert d["action"] == "answer" and d["reply"]["entry_id"] == "chilli_leaf_curl_thrips" and d["reply"]["safety_key"] == "safety_spray"


def test_noise_bands():
    assert ask("tomato spots", 0.4)["action"] == "retry"
    d = ask("tomato spots", 0.35, context={"noise_fails": 1})
    assert d["action"] == "noise_offer"
    assert ask("టమాటా ఆకుల మీద గోధుమ రంగు మచ్చలు", 0.75)["action"] == "confirm"


def test_followup_and_cap():
    assert ask("my plant has a problem")["prompt"] == "ask_crop"
    assert ask("my plant has a problem", context={"asked": 3})["action"] == "escalate"


def test_any_crop_gets_general_advice():
    d = ask("बैंगन के पत्तों पर भूरे धब्बे हैं और पत्ते पीले पड़ रहे हैं", lang="hi")
    assert d["action"] == "answer" and d["reply"]["generic"] and d["reply"]["generic_key"] == "generic_note"
    d = ask("banana plants are wilting and leaves turning yellow, roots look bad")
    assert d["action"] == "answer" and d["reply"]["entry_id"] == "any_wilt_yellow"
    # crop-specific advice still wins when the crop is in the knowledge base
    assert ask("tomato leaves brown spots yellow rings")["reply"]["entry_id"] == "tomato_early_blight"


def test_safety_and_offtopic():
    assert ask("tomato early blight how much ml per litre should I mix")["prompt"] == "dose_safety"
    assert ask("what is the cricket score today")["action"] == "offtopic"
    assert ask("coffee leaves have spots")["action"] == "unsupported_crop"
    assert ask("tomato leaves spots, whole field is affected")["prompt"] == "widespread"


def test_chat_without_a_key_is_graceful():
    providers.llm_name = lambda: None  # pretend no LLM key is set
    r = client.post("/api/chat", json={"messages": [{"role": "user", "text": "hi"}], "lang": "en"})
    assert r.status_code == 200 and r.json()["available"] is False
    assert client.post("/api/context/extract", data={"text": "pH 6"}).json()["available"] is False
    fw = client.get("/api/kb").json()
    assert len(fw["entries"]) >= 27


def test_redis_backend_with_a_fake_upstash():
    """On Vercel escalations live in Redis. Same functions, in-memory fake, no network."""
    import os

    import database as db

    store, lists = {}, {}

    def fake(*a):
        c = a[0]
        if c == "INCR":
            store[a[1]] = int(store.get(a[1], 0)) + 1
            return store[a[1]]
        if c == "SET":
            store[a[1]] = a[2]
            return "OK"
        if c == "GET":
            return store.get(a[1])
        if c == "RPUSH":
            lists.setdefault(a[1], []).append(int(a[2]))
            return len(lists[a[1]])
        if c == "LRANGE":
            return list(lists.get(a[1], []))
        if c == "MGET":
            return [store.get(k) for k in a[1:]]
        raise AssertionError("unexpected command " + c)

    old_cmd = db._cmd
    os.environ["KV_REST_API_URL"], os.environ["KV_REST_API_TOKEN"] = "http://fake", "x"
    db._cmd = fake
    try:
        assert db.using_redis()
        esc = db.create("dev1", "te", "టమాటా మచ్చలు", "tomato", None, None, "noisy_audio", b"\xff\xd8jpegbytes", None, "{}")
        assert [r["id"] for r in db.list_all()] == [esc] and db.list_all()[0]["has_photo"]
        assert db.open_for("dev1") == [esc] and db.photo_bytes(esc) == b"\xff\xd8jpegbytes"
        db.reply(esc, "I will visit tomorrow", "en", "I will visit tomorrow")
        assert db.replies_for("dev1")[0]["reply_text"] == "I will visit tomorrow" and db.open_for("dev1") == []
    finally:
        db._cmd = old_cmd
        os.environ.pop("KV_REST_API_URL", None)
        os.environ.pop("KV_REST_API_TOKEN", None)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
