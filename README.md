# Kisan Vaani · కిసాన్ వాణి · किसान वाणी

**A voice-first crop advisor for smallholder farmers. Speak a crop problem in Telugu, Hindi or Tamil, hear a short spoken answer in the same language: what it likely is, what to do today, what to avoid. If it is not sure, it hands over to a human extension officer, who replies by voice note. The farmer never types.**

Built for *Build for Bharat, Round 2* · theme: **Livelihoods and small business** · pilot: tomato growers around Warangal, Telangana.

🌐 **Live demo:** https://kisan-vaani-six.vercel.app (same code as this repo; tap 🎬 Demo, or open https://kisan-vaani-six.vercel.app/?demo=tomato)

## Screenshots

| Ask by voice (Telugu) | Spoken answer with the reasoning | Farm assistant chat (Gemini) |
|---|---|---|
| <img src="docs/screenshots/01-ask-home.png" width="260"> | <img src="docs/screenshots/02-farmer-answer.png" width="260"> | <img src="docs/screenshots/05-farm-assistant.png" width="260"> |

| Crop library | Field weather | System status |
|---|---|---|
| <img src="docs/screenshots/03-crop-library.png" width="260"> | <img src="docs/screenshots/04-field-weather.png" width="260"> | <img src="docs/screenshots/07-system-status.png" width="260"> |

**Extension officer desk** (urgent cases first, quick replies, voice-typed with Wispr Flow):

<img src="docs/screenshots/08-officer-desk.png" width="640">

**About page** with the Scaler × Wispr Flow section: [`docs/screenshots/06-about.png`](docs/screenshots/06-about.png)

Try them without a microphone: open `/?demo=tomato` (spoken Telugu answer with rain context), `/?demo=chilli` (Telugu-English mix with a no-dose safety line) or `/?demo=noisy` (noisy field, officer escalation). In the chat, type `/sample` to load a demo farm.

> ⚠️ **Demo data, not agronomic advice.** The knowledge base (`backend/data/kb.json`) is a 27-entry demo set (20 crop-specific, 7 general any-crop entries) written from general public extension knowledge. It must be reviewed by an agronomist before real use. The app never outputs pesticide names, doses or mixing ratios.

## Pages

| Page | What it is |
|---|---|
| `/` Ask | The voice screen: big microphone, 4 languages (Telugu, Hindi, Tamil, English), photo, reply card, diary, 🎬 Demo |
| `/chat` Farm assistant | A Gemini chat that knows your farm. Type `/upload` to add a soil report, NDVI data, photo or farm details; it also pulls live weather, soil moisture and evapotranspiration for your location. Voice in (mic) and voice out (🔊), 4 languages, slash commands (`/ph`, `/ndvi`, `/weather`, `/context`, `/help`) |
| `/crops` Crop library | All 27 problems by crop, searchable, in 4 languages, with a 🔊 button to hear each one |
| `/weather` Field weather | Rain for the past 3 and next 3 days at the farmer's location (Warangal by default) with a plain-language note |
| `/about` About | Landing page: problem, how it works, safety, FAQ, and the **Scaler × Wispr Flow** section with buttons (Try the live demo, Get Wispr Flow, View on GitHub, Request a pilot) |
| `/status` System status | Which providers are live, knowledge-base stats, escalation counts, and a live key test |
| `/officer` Officer desk | Cases ranked by urgency, extracted fields, quick replies, voice-typed replies |

## For the judges: how this maps to the criteria

| Criterion | Where to look |
|---|---|
| Problem size, urgency, reach | `docs/Kisan-Vaani-Pitch-Deck.pdf` (14 pages of text, every figure cited), source text in `docs/DECK.md` |
| Truly voice-first | One microphone button; input is by voice only. 🎬 Demo injects transcripts into the *same* voice pipeline for judges without a mic |
| Working build, code written for this | `docker compose up --build`, no `.env`, no keys. All code is original to this repo: `backend/understand.py` (extractor, scoring, decisions), `frontend/src/Farmer.tsx` (voice state machine), `voice.ts`, `offline.ts`, `Officer.tsx`, plus the hand-written knowledge base, synonym map and Telugu/Hindi/Tamil prompt set |
| Deck, code, video and app match | `docs/SUBMISSION_CHECKLIST.md` maps each claim to the code; deck slide 4 lists only what is built |
| Third-party pieces (not our code) | React, Vite, Tailwind, FastAPI, SQLite, nginx; browser Web Speech API; Open-Meteo; optional Sarvam, Gemini, Claude; Wispr Flow for officer dictation. All behind small interfaces with fallbacks, listed with cost and risk in deck slide 10 |

## What makes it different

* **Built for the farmer's ear, not the screen.** Every fixed spoken line exists in Telugu, Hindi and Tamil (`frontend/src/i18n/prompts.json`), written as natural spoken language, not translated UI text. At most 3 questions per conversation, then an answer.
* **Every answer shows its working.** The reply card has the three spoken lines (🔍 ✅ ⛔) plus a detail layer: *how sure I am* (match score), *why I think so* (the symptoms it matched, in the farmer's script), local rain for the past and next 3 days, what to re-check tomorrow and when to call the officer. Demo mode adds a full step-by-step decision trace.
* **It knows what it does not know.** Weak match, unknown crop, whole field affected, or any dose question goes to a human, with the transcript, photo, location and *what the app understood* already attached. Anything outside the crop-specific entries gets clearly labelled general advice, never a guess presented as fact.
* **Safe by construction.** No pesticide names, doses or mixing ratios exist anywhere in the data. The LLM, when used, can only pick from our vocabulary, never write advice.
* **A human in the loop who also never types.** The officer desk ranks urgent cases first, offers one-tap quick replies in the farmer's language, and takes voice-typed replies (Wispr Flow).
* **Made for bad networks.** Installable web app whose shell works offline, an IndexedDB queue that sends and speaks the answer when the network returns, and a private on-phone **diary** of past problems and advice.
* **Works for any crop.** 7 crops with specific advice, 11 more with general advice.
* **Photo understanding.** With a Gemini, Groq or Claude key, a crop photo is read by a vision model and feeds the same knowledge-base match as speech.

## The problem

A farmer with 1 to 3 acres sees spots on tomato leaves. The nearest extension officer is far away, the farmer reads slowly or not at all, the shop owner recommends whatever he stocks, and a wrong spray costs a season's income. They can speak their problem easily. They cannot type it, search it, or fill a form. So the whole product is one big microphone button.

## Quick start

You need Docker and nothing else. **No `.env` file and no API keys.**

```powershell
docker compose up --build
```

* Farmer screen: <http://localhost:8080>
* Officer dashboard: <http://localhost:8080/officer>
* API health: <http://localhost:8080/api/health>

Use **Chrome** (desktop or Android) for the microphone. On first tap the app greets you; tap the big mic and speak. **No microphone? Tap 🎬 Demo**: three one-tap scenarios run the real pipeline.

## It works without any keys

| Feature | Keyless default (what you get from `docker compose up`) | Optional upgrade |
|---|---|---|
| Speech to text | Browser Web Speech API (`te-IN` / `hi-IN` / `ta-IN` from the language chip) | Sarvam Saaras, auto language detection |
| Text to speech | Browser `speechSynthesis`, picks a voice matching the language | Sarvam Bulbul |
| Understanding | Rule-based extractor + Telugu/Hindi/Tamil/English/romanised synonym map + KB scoring | Gemini or Claude extracts the same fields; officer replies get translated |
| Weather | Open-Meteo (no key): rain in the past 3 and next 3 days | n/a |
| Photo | Attached to the escalation for the officer | A vision LLM (Gemini, Groq or Claude) reads the photo, feeds the symptoms it sees into the same knowledge-base match as speech, and adds a note for the officer |

If a feature needs a key that is not set, the footer shows **"key not set"** and the app falls back. It never crashes. If your device has no voice for a language and no key is set, the reply is still shown as text with a small "voice for this language not available on this device" note. (Desktop Chrome often has no Telugu or Tamil voice; Android Chrome usually does.)

### Optional keys (`.env.example`)

**Full step-by-step guide: [`docs/SETUP_KEYS.md`](docs/SETUP_KEYS.md)** (where to get each key, what to paste, how to verify, troubleshooting). Short version: copy `.env.example` to `.env`, add your keys, run `docker compose up --build -d`, then open <http://localhost:8080/api/providers/check> or tap **🔑 Test my API keys** in the app footer.

| Variable | Enables | If empty |
|---|---|---|
| `SARVAM_API_KEY` | Sarvam Saaras speech-to-text (`saaras:v4`) + Bulbul text-to-speech (`bulbul:v4-flash`). Tunable: `SARVAM_STT_MODEL`, `SARVAM_STT_MODE`, `SARVAM_TTS_MODEL`, `SARVAM_SPEAKER_TE/HI/TA` | Browser STT/TTS |
| `GROQ_API_KEY` | Same LLM features through Groq's free tier (`GROQ_MODEL`, default `openai/gpt-oss-120b`; `GROQ_VISION_MODEL` for photo notes) | Rules only |
| `GEMINI_API_KEY` | LLM field extraction, officer-reply translation, photo note (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`, with automatic fallbacks if a model is retired) | Rules only; "translation key not set" on `/officer` |
| `ANTHROPIC_API_KEY` | Same as Gemini, used if no Gemini key (`ANTHROPIC_MODEL`, `LLM_PROVIDER` to force one) | Same |
| `DEFAULT_LAT` / `DEFAULT_LON` | Fallback location when geolocation is denied (default Warangal 17.97, 79.59) | Warangal |

The LLM may only choose from our canonical crop, symptom and plant-part terms. **All advice text comes from the knowledge base**, never from the LLM.

## How it works

```mermaid
flowchart LR
  F[Farmer: mic button] -->|speech| STT{STT}
  STT -->|browser Web Speech / Sarvam| T[Transcript + confidence]
  T --> API[POST /api/understand]
  subgraph Backend [FastAPI + SQLite]
    API --> EX[Extractor: synonym map + optional LLM]
    EX --> KB[(kb.json: 27 demo entries)]
    KB --> DEC{Decision}
    OM[Open-Meteo rain 3d back / 3d ahead] --> DEC
    DEC -->|score >= 0.6| REPLY[Reply: problem, do today, avoid]
    DEC -->|ask / confirm / retry| Q[One short question]
    DEC -->|unsure, dose question, most of field| ESC[(escalations table)]
  end
  REPLY --> TTS[TTS: browser or Sarvam] --> F
  Q --> TTS
  ESC --> O[/officer dashboard/]
  O -->|reply typed or voice-typed with Wispr Flow, translated if LLM key| ESC
  ESC -->|polled every 5 s| F
  F -.->|offline| IDB[(IndexedDB queue)] -.->|network back| API
```

* `frontend/` React + Vite + TypeScript + Tailwind, served by nginx. `Farmer.tsx` is the voice state machine, `voice.ts` wraps STT/TTS/barge-in, `offline.ts` is the IndexedDB queue, `demos.ts` holds the demo scenarios, `i18n/prompts.json` holds **every fixed spoken line** in Telugu (Telangana dialect), Hindi and Tamil.
* `backend/` FastAPI. `understand.py` is the extractor, KB scoring and decision logic; `providers.py` holds Open-Meteo, Gemini/Claude and Sarvam behind small functions; `database.py` is the SQLite escalations store (Docker volume `kisan-data`).
* Retrieval score = 0.3·crop match + 0.5·symptom overlap + 0.2·plant-part match, from 0 to 1. Answer if ≥ 0.6, otherwise escalate.
* **Any crop, not just tomato.** 7 crops have specific entries (tomato, chilli, paddy, cotton, maize, groundnut, pulses). Another 11 (brinjal, okra, onion, potato, banana, sugarcane, wheat, mango, turmeric, coconut, cucumber) are recognised and get **general advice for any crop** (fungal leaf spots, sucking pests, caterpillars, wilting and yellowing, powdery mildew and rust, fruit rot, flower drop), clearly labelled "general advice" in the UI and spoken. Crop-specific entries always win when they fit. Anything the KB cannot match goes to the extension officer.

### The voice flow

1. First tap anywhere: spoken greeting in the chosen language (browsers block autoplay) and one geolocation request (Warangal if denied).
2. Tap the mic once and speak. It stops after 1.5 s of silence and shows the transcript in the farmer's script.
3. Crop, symptom, plant part, onset, rain and spread are extracted. If the crop is missing, or two of symptom / part / onset are missing, it asks **one** short spoken follow-up. At most **3 questions per conversation**, confirmations included, then it answers.
4. If thinking takes more than 3 s it says "Let me check…".
5. Reply in three sentences (problem with rain context, do today, avoid) as a 🔍 ✅ ⛔ card, then "Shall I repeat, or do you have another question?" Buttons: 🔁 Repeat, 🐢 Slower (rate 0.75), 👨‍🌾 Talk to an officer.
6. Yes/no works by voice (avunu/kaadu, haan/nahi, aamaa/illai, yes/no) or by tap. Tapping the mic while it speaks stops playback and listens (barge-in). Voice barge-in (talking over it) is on by default on phones and off on desktop, because laptop speakers leak into the microphone; there is a footer toggle.

### When things go wrong (each one is demoable in 🎬 Demo → More failure paths)

| Situation | What the app does | Demo |
|---|---|---|
| Noise, confidence < 0.7 | "I could not hear clearly, move away from the noise…" and listens again. Second failure: offers 📷 photo-only or 👨‍🌾 officer | Noisy field |
| Misheard, confidence 0.7 to 0.8 | Echoes crop + symptom back ("You said tomato, brown spots, is that right?") before advising | Misheard |
| Confidence 0 (Web Speech often returns 0) | Treated as unknown; decides by KB match strength (confirm if < 0.75) | trace panel |
| Dialect word with an uncertain meaning | Confirms aloud ("You said the leaves are curling upward, is that right?") | Dialect word |
| Mixed language ("spray cheyyala?") | Accepts code-switching, keeps English words, replies in the main language | Chilli |
| Silence | After 6 s: "I am listening…". After a second silence it stops and shows the mic | Silence |
| Off-topic | Politely says it only helps with crop problems | Off-topic |
| Weak network | Saves the request in IndexedDB, says "Saved, will reply when the network returns", sends and speaks the reply when back online. Footer toggle **simulate offline** | Weak network |
| Unsupported language, or a crop it has never heard of (e.g. coffee) | Says so kindly, offers Telugu, Hindi, Tamil or the officer | Unsupported ×2 |
| Not sure (score < 0.6), crop unknown, most of the field affected, or a pesticide dose question | "I am not sure" and offers an extension officer; a tap or spoken "yes" creates the escalation. Never gives doses | Dose, Most of field |

### Officer view (`/officer`)

No login (it is a prototype). A desk with open / urgent / replied counts and average reply time. Each case shows time, language, transcript, photo, crop, a map link, why it was escalated, **the fields the app extracted and its decision trace**, and status. Urgent cases (dose questions, whole field affected) sort first. One-tap quick replies (visit tomorrow, clearer photo, do not spray yet, bring a sample to KVK, watch and report) fill the box in the farmer's language. The officer types, or dictates with **Wispr Flow** (OS-level dictation into the normal textarea), and sends. With an LLM key the reply is translated into the farmer's language; without one the officer picks the reply language and sees "translation key not set — reply in the farmer's language". The farmer screen polls every 5 s and shows a **🎙 Officer replied** bubble that plays through TTS.

## Demo instructions

1. `docker compose up --build`, open <http://localhost:8080> in Chrome, tap 🎬 **Demo**.
2. **Tomato: brown spots after rain** (Telugu). Expect early blight with rain context, plus the trace panel (transcript → fields → KB score → weather → decision).
3. **Chilli: Telugu-English mix**. Leaf curl with whitefly; because the farmer asks about spraying, only a no-dose safety line is added.
4. **Noisy field**. Confidence 0.4 → retry → fail → officer. Open <http://localhost:8080/officer>, reply, and the farmer tab speaks it within 5 s.
5. **Weak network**. Runs a scenario offline, then untick *simulate offline* in the footer.

Demo scenarios inject a transcript plus a confidence in place of the microphone and then run the **real** pipeline. **More → any crop** has brinjal (Hindi) and mango (Telugu) to show general advice for crops without a dedicated entry.

## Built with Wispr Flow

The officer-side reply box is a plain textarea on purpose: officers dictate into it with Wispr Flow, at the OS level, in any language, hands-free in the field. The UI labels that path "Voice-typed with Wispr Flow".
## Smoke test

```powershell
docker compose run --rm api python -m pytest -q
```

## Live link on Vercel (optional bonus)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FManipal03%2Fkisan-vaani)

The repo includes `vercel.json` and `api/index.py`, so Vercel serves the frontend as static files and the FastAPI backend as a serverless function. Add an Upstash Redis integration (free) so the officer desk keeps its cases. Step by step: [`docs/DEPLOY_VERCEL.md`](docs/DEPLOY_VERCEL.md).

## One-click deploy on Render (alternative)

A root `Dockerfile` builds the frontend and serves it from the API in a single container. On Render: **New + → Blueprint →** pick this repo (`render.yaml`). Railway: **New Project → Deploy from GitHub repo**, it picks up the `Dockerfile`. Render and Railway give HTTPS, which the microphone requires. Free tiers sleep when idle and the SQLite file resets on redeploy; fine for a demo.

## Choices I made (ambiguous in the brief)

* The demo's chilli transcript starts with "mirchi pantalo" so the crop is explicit; the rest is the transcript from the brief.
* The ask-a-follow-up rule: ask when the crop is missing, or when two of symptom / plant part / onset are missing. Spread (few / most of the field) is captured but never asked.
* Web Speech `confidence = 0` means unknown, not "bad".
* No auth on `/officer`, no state library, no tests beyond the API smoke test, as the brief asked.

## Limitations

* Demo knowledge base (27 entries; 7 crops with specific advice, many more with general advice). Not agronomic advice. Needs expert review and local validation before any real use.
* Browser speech recognition quality varies by device and dialect; Web Speech needs a network connection and is Chrome-centric. Telugu and Tamil TTS voices are often missing on desktop.
* Sarvam and LLM paths follow the providers' documented REST APIs (checked 30 Nov 2026) but I could not exercise them without keys. Use **🔑 Test my API keys** to verify yours in seconds.
* Open-Meteo is free for non-commercial use; a commercial launch needs a paid plan or another weather source.
* No authentication, rate limiting or personal-data protection yet. Photos and transcripts are stored in the Docker volume.

## Built by

**Sabhavat Manipal**, SR University. Solo entry for Build for Bharat Round 2 (Scaler × Wispr Flow).

* ✉️ Work with me: [manipalsabhavat@gmail.com](mailto:manipalsabhavat@gmail.com)
* LinkedIn: https://www.linkedin.com/in/manipalsabhavat/
* X: https://x.com/ManipalSabhavat
* GitHub: https://github.com/Manipal03

FPOs, KVKs and agri programmes: [request a pilot](https://github.com/Manipal03/kisan-vaani/issues/new?title=Pilot%20request%3A%20Kisan%20Vaani).

## License

MIT, see `LICENSE`.
