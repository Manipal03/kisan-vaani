"""Builds the Kisan Vaani demo video (about 2:45) from the REAL running app.

Stages:  python video/make_video.py tts       generate the voices (Sarvam) into the work folder
         python video/make_video.py capture   drive the real app in headless Edge and record the screen
         python video/make_video.py encode    mix voices + music and render video/out/Kisan-Vaani-Demo.mp4
         python video/make_video.py all       everything

Needs: the app on http://localhost:8081 (see video/README.md), Edge or Chrome, Python 3 with websockets, numpy,
imageio-ffmpeg, httpx. Keys are read from the project's .env (SARVAM_API_KEY) and never printed.
If video/farmer_live.wav exists it replaces the generated farmer voice in the first scene (the live voice moment).
"""
import asyncio
import base64
import http.server
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import wave
from pathlib import Path

import httpx
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
VID = Path(__file__).resolve().parent
OUT = VID / "out"
WORK = Path(os.getenv("VIDEO_WORK", tempfile.gettempdir())) / "kv-video-work"
AUDIO = WORK / "audio"
FRAMES = WORK / "frames"
BASE = "http://localhost:8081"          # the clean demo instance of the app
COMP = "http://localhost:8099/compose.html"
EDGE = [p for p in [r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                    r"C:\Program Files\Google\Chrome\Application\chrome.exe"] if Path(p).exists()][0]
TOTAL = 165.0

KB = json.loads((ROOT / "backend/data/kb.json").read_text(encoding="utf-8"))["entries"]
PR = json.loads((ROOT / "frontend/src/i18n/prompts.json").read_text(encoding="utf-8"))
ENTRY = {e["id"]: e for e in KB}


def key():
    m = re.search(r"^SARVAM_API_KEY=(.+)$", (ROOT / ".env").read_text(encoding="utf-8-sig"), re.M)
    return m.group(1).strip().strip('"')


# ------------------------------------------------------------------ voices
# name -> (language, model, speaker, text)
NARRATOR = ("en-IN", "bulbul:v4-flash", "simran_en_customer")
FARMER = ("te-IN", "bulbul:v4-flash", "tarun_te_narration")
APP = ("te-IN", "bulbul:v4-flash", "kavitha_te_conversation")
T = ENTRY["tomato_early_blight"]["reply"]["te"]
C = ENTRY["chilli_leaf_curl_thrips"]["reply"]["te"]

LINES = {
    # narrator (English)
    "v1": (NARRATOR, "A tomato farmer in Warangal sees spots on his leaves. The officer is hours away. Typing is not an option. Speaking is. This is Kisan Vaani."),
    "v2": (NARRATOR, "Spoken back in Telugu: what it is, what to do today, and what to avoid. With how sure it is, why, and the local rain. And never a dose: always follow the label."),
    "v3": (NARRATOR, "Telugu mixed with English? It understands. He asked about spraying, so it adds a safety line, never a dose."),
    "v4": (NARRATOR, "Now a noisy field. Low confidence, so it asks him to repeat. Still unclear, so it never guesses: it sends the case to an extension officer."),
    "v5": (NARRATOR, "The officer sees the case with what the app understood, and replies by voice typing with Wispr Flow."),
    "v6": (NARRATOR, "Back on the farmer's phone, the reply arrives within seconds, spoken in Telugu."),
    "v7": (NARRATOR, "A Gemini farm assistant knows your soil, crop, NDVI and live weather. Type slash upload to add a soil report."),
    "v8": (NARRATOR, "Kisan Vaani. Advice in his language, in his hands, with a human behind it. Live now."),
    # farmer
    "f1": (FARMER, "టమాటా ఆకుల మీద గోధుమ రంగు మచ్చలు ఉన్నాయి, చుట్టూ పసుపు రింగులు, వర్షం తర్వాత వచ్చాయి"),
    "f2": (FARMER, "మిర్చి పంటలో ఆకులు ముడత పడుతున్నాయి, చిన్న తెల్ల పురుగులు ఉన్నాయి, స్ప్రే చేయాలా"),
    # the app's own spoken lines (same text and voice as the app)
    "a1": (APP, T["problem"] + " " + PR["rain_past"]["te"]),
    "a2": (APP, T["today"]),
    "a3": (APP, T["avoid"]),
    "c1": (APP, C["problem"]),
    "c2": (APP, PR["safety_spray"]["te"]),
    "o1": (APP, PR["officer_replied"]["te"] + " మీ ఫొటో చూశాను. ఇప్పుడే ఏ మందూ కొట్టకండి. రేపు ఉదయం నేను మీ పొలానికి వస్తాను."),
}
OFFICER_TEXT = "మీ ఫొటో చూశాను. ఇప్పుడే ఏ మందూ కొట్టకండి. రేపు ఉదయం నేను మీ పొలానికి వస్తాను."


def synth(name):
    (lang, model, speaker), text = LINES[name]
    path = AUDIO / f"{name}.wav"
    if path.exists():
        return path
    for mod, spk in [(model, speaker), ("bulbul:v3", "kavitha" if lang == "te-IN" else "priya")]:
        r = httpx.post("https://api.sarvam.ai/text-to-speech", headers={"api-subscription-key": key()}, timeout=60,
                       json={"text": text, "language_code": lang, "model": mod, "speaker": spk, "pace": 1.0, "speech_sample_rate": 24000, "output_audio_codec": "wav"})
        if r.status_code == 200:
            path.write_bytes(base64.b64decode(r.json()["audios"][0]))
            return path
        print(f"  {name}: {mod}/{spk} -> HTTP {r.status_code}, trying fallback")
    raise SystemExit(f"could not synthesise {name}")


def dur(path):
    with wave.open(str(path), "rb") as w:
        return w.getnframes() / w.getframerate()


def stage_tts():
    AUDIO.mkdir(parents=True, exist_ok=True)
    for n in LINES:
        p = synth(n)
        print(f"  {n}: {dur(p):5.1f}s")


# ------------------------------------------------------------------ the CDP driver
class Cdp:
    def __init__(self, ws):
        self.ws, self.n, self.pending, self.ctx, self.frames, self.t0 = ws, 0, {}, {}, [], None

    async def start(self):
        self.reader = asyncio.create_task(self._read())

    async def _read(self):
        async for raw in self.ws:
            m = json.loads(raw)
            if "id" in m and m["id"] in self.pending:
                self.pending.pop(m["id"]).set_result(m)
            elif m.get("method") == "Page.screencastFrame":
                p = m["params"]
                now = time.time()
                if self.t0 is None:
                    self.t0 = now
                i = len(self.frames)
                try:
                    (FRAMES / f"{i:06d}.jpg").write_bytes(base64.b64decode(p["data"]))
                    self.frames.append(now - self.t0)
                except OSError as e:  # disk full: keep the reader alive so the run still finishes
                    print("frame write failed:", e)
                asyncio.create_task(self.send("Page.screencastFrameAck", {"sessionId": p["sessionId"]}))
            elif m.get("method") == "Runtime.executionContextCreated":
                c = m["params"]["context"]
                self.ctx[c["id"]] = c
            elif m.get("method") == "Runtime.executionContextDestroyed":
                self.ctx.pop(m["params"]["executionContextId"], None)
            elif m.get("method") == "Runtime.executionContextsCleared":
                self.ctx.clear()

    async def send(self, method, params=None):
        self.n += 1
        fut = asyncio.get_event_loop().create_future()
        self.pending[self.n] = fut
        await self.ws.send(json.dumps({"id": self.n, "method": method, "params": params or {}}))
        return (await fut).get("result", {})

    async def js(self, expr):
        r = await self.send("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True})
        return r.get("result", {}).get("value")

    def app_ctx(self):
        ids = [c["id"] for c in self.ctx.values() if c.get("origin", "").startswith(BASE) and c.get("auxData", {}).get("isDefault")]
        return max(ids) if ids else None

    async def app(self, expr):
        cid = self.app_ctx()
        if cid is None:
            return None
        r = await self.send("Runtime.evaluate", {"expression": expr, "contextId": cid, "awaitPromise": True, "returnByValue": True})
        return r.get("result", {}).get("value")


async def stage_capture():
    import websockets

    FRAMES.mkdir(parents=True, exist_ok=True)
    for f in FRAMES.glob("*.jpg"):
        f.unlink()
    # serve compose.html
    handler = lambda *a, **k: http.server.SimpleHTTPRequestHandler(*a, directory=str(VID), **k)  # noqa: E731
    handler.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8099), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    prof = tempfile.mkdtemp(prefix="kvedge")
    edge = subprocess.Popen([EDGE, "--headless=new", "--remote-debugging-port=9333", f"--user-data-dir={prof}", "--window-size=1920,1080",
                             "--autoplay-policy=no-user-gesture-required", "--mute-audio", "--hide-scrollbars", "--disable-gpu", "about:blank"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        ws_url = None
        for _ in range(60):
            try:
                tabs = httpx.get("http://127.0.0.1:9333/json", timeout=2).json()
                ws_url = next(t["webSocketDebuggerUrl"] for t in tabs if t["type"] == "page" and t.get("url") == "about:blank")  # not the sync-confirmation dialog
                break
            except Exception:
                await asyncio.sleep(0.5)
        async with websockets.connect(ws_url, max_size=None) as ws:
            c = Cdp(ws)
            await c.start()
            for m in ("Page.enable", "Runtime.enable"):
                await c.send(m)
            await c.send("Emulation.setDeviceMetricsOverride", {"width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False})
            await c.send("Page.navigate", {"url": COMP})
            await asyncio.sleep(1.5)
            cues, marks = [], {}
            await run_timeline(c, cues, marks)
            await c.send("Page.stopScreencast")
            json.dump({"frames": c.frames, "cues": cues, "marks": marks}, open(WORK / "capture.json", "w"))
            print(f"captured {len(c.frames)} frames, {len(cues)} audio cues")
    finally:
        edge.terminate()
        srv.shutdown()


async def run_timeline(c, cues, marks):
    """Everything below happens in real time against the real app. t is seconds since the first frame."""
    await c.send("Page.startScreencast", {"format": "jpeg", "quality": 62, "maxWidth": 1920, "maxHeight": 1080, "everyNthFrame": 2})
    waited = 0.0
    while c.t0 is None:
        await asyncio.sleep(0.05)
        waited += 0.05
        if int(waited * 20) % 60 == 59:  # nudge a repaint if no frame has arrived
            await c.js("document.body.style.outline = document.body.style.outline ? '' : '1px solid transparent'")

    def now():
        return time.time() - c.t0

    async def until(t):
        d = t - now()
        if d > 0:
            await asyncio.sleep(d)

    def cue(t, name, gain=1.0):
        cues.append({"t": round(t, 2), "name": name, "gain": gain})

    async def wait_app(cond, timeout):
        end = time.time() + timeout
        while time.time() < end:
            try:
                if await c.app(cond):
                    return True
            except Exception:
                pass
            await asyncio.sleep(0.3)
        return False

    async def open_app(url, mode="phone"):
        await c.js(f"openApp({json.dumps(url)}, {json.dumps(mode)})")
        await asyncio.sleep(1.2)
        await wait_app("!!document.querySelector('#root > *')", 12)

    async def caption(**kw):
        await c.js(f"caption({json.dumps(kw, ensure_ascii=False)})")

    D = {n: dur(AUDIO / f"{n}.wav") for n in LINES}
    live = VID / "farmer_live.wav"
    if live.exists():
        (AUDIO / "f1.wav").write_bytes(live.read_bytes())
        D["f1"] = dur(AUDIO / "f1.wav")

    # ---------------------------------------------------------------- 0:00 intro
    await c.js("showLayer('intro'); playIntro()")
    cue(0.8, "v1")

    # ---------------------------------------------------------------- scene 2: live Telugu, tomato
    await until(12.4)
    await c.js("showLayer('stage')")
    await caption(head="Speak. In <em>Telugu</em>.", sub="Tap the mic, describe the problem. No typing, no forms.", chips=[["🎤 Voice in", "amber"], ["🔤 Transcript in his script", ""], ["📷 Photo optional", ""]])
    await open_app(f"{BASE}/?demo=tomato")
    t_listen = max(now(), 13.6)
    cue(t_listen, "f1")
    await until(t_listen + 0.5)
    await caption(subtitle="My tomato leaves have brown spots with yellow rings, after the rain.", who="FARMER · TELUGU")
    await until(t_listen + D["f1"] + 0.4)
    await caption(subtitle="")
    ok = await wait_app("document.body.innerText.includes('PJTSAU')", 25)
    t_card = now()
    marks["tomato_card"] = [t_card, ok]
    await caption(head="A spoken answer.<br><em>Three icons.</em>", sub="What it likely is, what to do today, what to avoid.", chips=[["🔍 Likely problem", "amber"], ["✅ Do today", "green"], ["⛔ Avoid", "red"]])
    await c.app("window.scrollTo({top: 330, behavior: 'smooth'})")
    t = t_card + 0.6
    for name, sub in (("a1", "This looks like early blight in your tomato. Recent rain makes it worse."),
                      ("a2", "Today, remove the spotted lower leaves and keep them out of the field."),
                      ("a3", "Do not water on the leaves. Do not spray before checking the label with your shop.")):
        if t + D[name] > 43.0:
            break
        cue(t, name)
        await until(t + 0.3)
        await caption(subtitle=sub, who="KISAN VAANI · SPOKEN IN TELUGU")
        t += D[name] + 0.5
    await until(t)
    await caption(subtitle="")
    await caption(head="It shows <em>its working</em>.", sub="How sure, why, local rain, what to re-check. Never a dose.", chips=[["🎯 How sure", "amber"], ["🧩 Why: matched symptoms", ""], ["🌧 Real rain data", ""], ["🧤 Follow the label", "green"]])
    await c.app("window.scrollTo({top: 760, behavior: 'smooth'})")
    cue(44.0, "v2")

    # ---------------------------------------------------------------- scene 3: Telugu + English, chilli
    await until(56.6)
    await caption(head="Mixed language?<br><em>No problem.</em>", sub="Telugu with English words, and a question about spraying.", chips=[["🗣️ Code-mixed speech", "amber"], ["🧤 Safety line, no dose", "green"]])
    await open_app(f"{BASE}/?demo=chilli")
    t_listen = max(now(), 57.8)
    cue(t_listen, "f2")
    await until(t_listen + 0.5)
    await caption(subtitle="Chilli leaves are curling, tiny white insects. Should I spray?", who="FARMER · TELUGU + ENGLISH")
    await until(t_listen + D["f2"] + 0.4)
    await caption(subtitle="")
    ok = await wait_app("document.body.innerText.includes('PJTSAU')", 25)
    t_card = now()
    marks["chilli_card"] = [t_card, ok]
    await c.app("window.scrollTo({top: 330, behavior: 'smooth'})")
    t = t_card + 0.6
    for name, sub in (("c1", "This looks like leaf curl in your chilli, caused by thrips and whitefly."),
                      ("c2", "Do not spray on your own. Read the label, wear gloves, ask your shop or officer.")):
        if t + D[name] > 85.0:
            break
        cue(t, name)
        await until(t + 0.3)
        await caption(subtitle=sub, who="KISAN VAANI · SPOKEN IN TELUGU")
        t += D[name] + 0.5
    await until(t)
    await caption(subtitle="")
    await c.app("window.scrollTo({top: 760, behavior: 'smooth'})")

    # ---------------------------------------------------------------- scene 4: noisy -> officer -> Wispr Flow -> farmer
    await until(87.0)
    await caption(head="A <em>noisy</em> field.", sub="Confidence is low, so it asks again. Still unclear? It never guesses.", chips=[["🔊 Noise detected", "red"], ["🔁 Asks to repeat", ""], ["👨‍🌾 Escalates to an officer", "amber"]])
    await open_app(f"{BASE}/?demo=noisy")
    cue(88.0, "v4")
    ok = await wait_app("document.body.innerText.includes('ఆఫీసర్ దగ్గర')", 30)
    marks["escalated"] = [now(), ok]
    await until(99.2)
    await caption(head="The <em>officer desk</em>.", sub="Urgent first. What the app understood. Replies voice-typed with Wispr Flow.", chips=[["🎙 Voice-typed with Wispr Flow", "amber"], ["⚡ One-tap quick replies", ""]])
    await open_app(f"{BASE}/officer", "desk")
    cue(100.0, "v5")
    await wait_app("!!document.querySelector('textarea')", 10)
    await until(104.0)
    await c.app("(() => { const t = document.querySelector('textarea'); t.scrollIntoView({block: 'center'}); t.focus(); })()")
    for w in OFFICER_TEXT.split(" "):  # dictation: word by word, like Wispr Flow
        await c.send("Input.insertText", {"text": w + " "})
        await asyncio.sleep(0.32)
    await asyncio.sleep(0.6)
    await c.app("[...document.querySelectorAll('button')].find(b => b.innerText.includes('Send voice note'))?.click()")
    marks["sent"] = now()
    await until(113.8)
    await caption(head="Back on the <em>farmer's phone</em>.", sub="The reply arrives within seconds and is spoken in Telugu.", chips=[["🎙 Officer replied", "green"]], subtitle="")
    await open_app(f"{BASE}/")
    cue(114.5, "v6")
    ok = await wait_app("document.body.innerText.includes('ఆఫీసర్ సమాధానం')", 20)
    t_reply = now()
    marks["officer_reply"] = [t_reply, ok]
    await c.app("window.scrollTo({top: 300, behavior: 'smooth'})")
    cue(max(t_reply + 0.4, 120.5), "o1")
    await until(max(t_reply + 0.6, 120.8))
    await caption(subtitle="I saw your photo. Do not spray anything yet. I will visit your field tomorrow morning.", who="OFFICER'S VOICE NOTE · TELUGU")
    await until(129.5)
    await caption(subtitle="")

    # ---------------------------------------------------------------- scene 5: Gemini farm assistant
    await until(131.5)
    await caption(head="A <em>farm assistant</em><br>that knows your farm.", sub="Soil, crop, NDVI, location and live weather, plus your own uploads.", chips=[["📎 /upload a soil report", "amber"], ["🌡 Live weather + soil moisture", ""], ["🔊 Voice in and out", "green"]])
    await open_app(f"{BASE}/?x=1")
    await c.app("localStorage.setItem('kv-lang', 'en')")
    await open_app(f"{BASE}/chat?sample=1&ask=" + "Should%20I%20irrigate%20today%3F%20Is%20my%20soil%20OK%3F")
    cue(133.0, "v7")
    ok = await wait_app("document.body.innerText.includes('✔')", 30)
    marks["chat_reply"] = [now(), ok]

    # ---------------------------------------------------------------- 2:31 outro
    await until(151.6)
    await caption(head="", sub="", chips=[], subtitle="")
    await c.js("showLayer('outro'); playOutro()")
    cue(152.4, "v8")
    await until(TOTAL)


# ------------------------------------------------------------------ audio + encode
def music(path, seconds):
    sr = 44100
    t = np.arange(int(sr * seconds)) / sr
    chords = [[220.00, 261.63, 329.63], [174.61, 220.00, 261.63], [261.63, 329.63, 392.00], [196.00, 246.94, 293.66]]  # Am F C G
    out = np.zeros_like(t)
    for i, ch in enumerate(chords * int(seconds // 32 + 1)):
        s, e = i * 8.0, min(seconds, i * 8.0 + 8.6)
        if s >= seconds:
            break
        m = (t >= s) & (t < e)
        tt = t[m] - s
        env = np.minimum(1, tt / 2.0) * np.exp(-np.maximum(0, tt - 6.5) * 1.6)
        for f in ch:
            out[m] += env * (np.sin(2 * np.pi * f * tt) + .35 * np.sin(2 * np.pi * 2 * f * tt)) * .09
        # soft plucked arpeggio
        for k in range(16):
            tn = s + k * 0.5
            if tn >= seconds:
                break
            f = ch[k % 3] * 2
            mm = (t >= tn) & (t < tn + 1.2)
            x = t[mm] - tn
            out[mm] += np.exp(-x * 3.2) * np.sin(2 * np.pi * f * x) * .05
    fade = np.minimum(1, t / 3.0) * np.minimum(1, (seconds - t) / 4.0)
    out = out * fade
    out = out / max(1e-6, np.abs(out).max()) * .9
    pcm = (np.stack([out, out], axis=1) * 32767).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


def stage_encode():
    import imageio_ffmpeg

    ff = imageio_ffmpeg.get_ffmpeg_exe()
    cap = json.load(open(WORK / "capture.json"))
    OUT.mkdir(parents=True, exist_ok=True)
    frames, cues, m = cap["frames"], cap["cues"], cap["marks"]
    # the real app sets its own pace (it waits for its own speech), so voice cues in the officer scene follow what was recorded
    for c in cues:
        if c["name"] == "v5":
            c["t"] = round(m["escalated"][0] + 1.4, 2)
        elif c["name"] == "v6":
            c["t"] = round(m["sent"] + 0.9, 2)
        elif c["name"] == "o1":
            c["t"], c["dur"] = round(m["sent"] + 6.3, 2), 7.0
        elif c["name"] == "v7":
            c["t"] = max(c["t"], 134.3)
    # frame list with durations
    lst = WORK / "frames.txt"
    with open(lst, "w") as f:
        for i, t in enumerate(frames):
            nxt = frames[i + 1] if i + 1 < len(frames) else TOTAL
            f.write(f"file '{(FRAMES / f'{i:06d}.jpg').as_posix()}'\nduration {max(0.001, nxt - t):.4f}\n")
        f.write(f"file '{(FRAMES / f'{len(frames) - 1:06d}.jpg').as_posix()}'\n")
    silent = WORK / "silent.mp4"
    subprocess.run([ff, "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-vf", "fps=30,format=yuv420p",
                    "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-t", str(TOTAL), str(silent)], check=True)
    mus = WORK / "music.wav"
    music(mus, TOTAL)
    inputs = ["-i", str(silent), "-i", str(mus)]
    chains, labels = [], []
    for i, c in enumerate(cues):
        inputs += ["-i", str(AUDIO / f"{c['name']}.wav")]
        ms = int(c["t"] * 1000)
        trim = f",atrim=0:{c['dur']},afade=t=out:st={c['dur'] - 0.4}:d=0.4" if c.get("dur") else ""
        chains.append(f"[{i + 2}:a]aresample=44100,pan=stereo|c0=c0|c1=c0{trim},adelay={ms}|{ms},volume={c['gain']}[a{i}]")
        labels.append(f"[a{i}]")
    voice_gain = 1.0
    fc = ";".join(chains) + f";{''.join(labels)}amix=inputs={len(labels)}:normalize=0:dropout_transition=0,volume={voice_gain}[voice];" \
         f"[1:a]volume=0.20[m];[m][voice]amix=inputs=2:normalize=0:duration=longest,alimiter=limit=0.95[out]"
    final = OUT / "Kisan-Vaani-Demo.mp4"
    subprocess.run([ff, "-y", "-loglevel", "error", *inputs, "-filter_complex", fc, "-map", "0:v", "-map", "[out]", "-c:v", "copy",
                    "-c:a", "aac", "-b:a", "192k", "-t", str(TOTAL), "-movflags", "+faststart", str(final)], check=True)
    print(f"wrote {final}  ({final.stat().st_size / 1e6:.1f} MB, {TOTAL:.0f}s)")


if __name__ == "__main__":
    stage = sys.argv[1] if len(sys.argv) > 1 else "all"
    WORK.mkdir(parents=True, exist_ok=True)
    if stage in ("tts", "all"):
        stage_tts()
    if stage in ("capture", "all"):
        asyncio.run(stage_capture())
    if stage in ("encode", "all"):
        stage_encode()
