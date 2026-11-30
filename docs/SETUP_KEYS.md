# Setup guide: Sarvam voice and LLM keys (optional)

Kisan Vaani **works without any key**. Add keys only to upgrade it:

| Key | What it upgrades | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Natural Telugu / Hindi / Tamil **voice** (text to speech) and **speech recognition** with automatic language detection | Browser voices and browser speech recognition |
| `GEMINI_API_KEY`, `GROQ_API_KEY` **or** `ANTHROPIC_API_KEY` (one is enough) | Understands messy or code-mixed sentences, **translates the officer's reply** into the farmer's language, adds a one-line **photo note** for the officer | Rules engine, officer picks the reply language |

The **Farm assistant chat (`/chat`)** and reading uploaded reports need an LLM key; Gemini is best because it also reads PDFs and photos. You can set any combination; for the LLM, **one** of Gemini, Groq or Claude is enough. The LLM never writes advice: it only picks crop and symptom terms from our vocabulary, and every answer still comes from `backend/data/kb.json`.

> 🔒 **Keys are secrets.** Put them only in your local `.env` file (already in `.gitignore`). Never paste them into chats, screenshots, issues or the video. If one leaks, delete it in the provider's console and make a new one.

---

## Step 1. Get the keys

**Sarvam AI** (Indian-language speech)
1. Open the Sarvam docs at <https://docs.sarvam.ai> and sign in to the Sarvam dashboard from there.
2. Create an **API key** and copy it. Sarvam authenticates with the header `api-subscription-key`.
3. **Sarvam is not free forever.** New accounts get free credits (the docs say ₹100, the pricing page still says ₹1,000, so check your dashboard). Credits do not expire. After that it is pay-per-use: about ₹30 per hour of speech recognition and roughly ₹10 to ₹30 per 10,000 characters of voice. A typical answered question costs about ₹1, so ₹100 covers on the order of 100 questions. When credits run out the API returns HTTP 402 and Kisan Vaani silently falls back to the free browser voice.

**Groq** (LLM, free tier, works instead of Gemini)
1. Open the Groq console: <https://console.groq.com/keys> and sign in.
2. **Create API Key** and copy it.
3. The app uses `openai/gpt-oss-120b` (falls back to `openai/gpt-oss-20b`). Groq retired its Llama models on the free tier in 2026, so those names no longer work. Photo notes need an image model; Groq's is `qwen/qwen3.8-27b` (a *preview* model), set with `GROQ_VISION_MODEL`.
4. Honest caveat: Groq's docs do not state Telugu, Hindi or Tamil quality for these models. Use the officer-translation test below with a real Telugu sentence before relying on it. Free-tier limits are modest (check <https://console.groq.com/settings/limits>), which is fine for a demo.

**Google Gemini** (LLM, free tier available)
1. Open Google AI Studio: <https://aistudio.google.com/apikey> and sign in.
2. **Create API key** and copy it.
3. Privacy note: on Google's free tier, prompts may be used to improve their products. That is fine for a demo; for real farmers' data use a paid (billing-enabled) project.

**Anthropic Claude** (alternative to Gemini)
1. Open the Anthropic Console: <https://console.anthropic.com> and sign in.
2. **API keys → Create key**, copy it. Add a little credit under Billing.

## Step 2. Put them in `.env`

`.env` is a **file** (not a folder) in the project root, next to `docker-compose.yml`. It is already created for you with empty values and is ignored by git. If you ever need to recreate it:

```powershell
Copy-Item .env.example .env
notepad .env
```

Paste each key right after the `=` with no spaces and no quotes. The three lines that matter:

```ini
SARVAM_API_KEY=paste-your-sarvam-key-here
GROQ_API_KEY=paste-your-groq-key-here
GEMINI_API_KEY=
```

Leave `GEMINI_API_KEY` and `ANTHROPIC_API_KEY` empty if you use Groq. Everything else already has a good default; do not change it unless the key checker tells you a model name is gone.

## Step 3. Restart so the app picks them up

```powershell
docker compose up --build -d
```

(Changed only `.env`? `docker compose up -d --force-recreate api` is enough.)

## Step 4. Verify

Pick any one:

1. **Footer on the farmer screen** (<http://localhost:8080>): the pills now read `STT: saaras:v4 · TTS: bulbul:v4-flash · AI: gemini-3.5-flash-lite` instead of "browser" / "rules", and "key not set" disappears.
2. **🔑 Test my API keys**: open *⚙ Developer toggles* in the footer and tap the button. Each configured key gets one tiny live call and shows ✅ or ❌ with the reason and the time taken.
3. **Browser or terminal**: open <http://localhost:8080/api/providers/check>, or

```powershell
curl http://localhost:8080/api/providers/check
```

Typical result with all keys working:

```json
{
  "sarvam_stt": { "configured": true, "ok": true, "model": "saaras:v4", "detail": "key accepted, model reachable" },
  "sarvam_tts": { "configured": true, "ok": true, "model": "bulbul:v4-flash", "detail": "voice generated with bulbul:v4-flash" },
  "gemini":     { "configured": true, "ok": true, "model": "gemini-3.5-flash-lite", "detail": "answered with gemini-3.5-flash-lite" },
  "open_meteo": { "configured": true, "ok": true, "detail": "reachable" },
  "active": { "llm": "gemini", "stt": "sarvam", "tts": "sarvam" }
}
```

5. **Hear it:** tap the Telugu chip. With Sarvam active the name is spoken by the Bulbul voice even on a laptop with no Telugu system voice.

---

## All parameters (in `.env`)

| Variable | Default | What it does |
|---|---|---|
| `SARVAM_API_KEY` | empty | Turns on Sarvam speech-to-text and text-to-speech |
| `SARVAM_STT_MODEL` | `saaras:v4` | Speech-to-text model (`saaras:v3` is legacy) |
| `SARVAM_STT_MODE` | `transcribe` | `transcribe` native script · `codemix` keeps English words in Latin · `verbatim` · `translit` |
| `SARVAM_TTS_MODEL` | `bulbul:v4-flash` | Voice model (`bulbul:v3` also works) |
| `SARVAM_SPEAKER_TE` / `_HI` / `_TA` | `kavitha_te_conversation` / `simran_hi_conversation` / `vijay_ta_narration` | Voice persona per language. Names are tied to the model: for `bulbul:v3` use plain names such as `priya`, `kavitha`, `shubh` |
| `GEMINI_API_KEY` | empty | Turns on the Gemini LLM features |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | If a model is retired the app automatically tries `gemini-3.8-flash`, then `gemini-2.5-flash-lite` |
| `GROQ_API_KEY` | empty | Turns on the Groq LLM features |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Text model (fallbacks: `openai/gpt-oss-20b`) |
| `GROQ_VISION_MODEL` | `qwen/qwen3.8-27b` | Image model for photo notes (preview) |
| `ANTHROPIC_API_KEY` | empty | Turns on the Claude LLM features |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5` | Claude model |
| `LLM_PROVIDER` | `auto` | `auto` = first key set (Gemini, then Groq, then Claude) · `gemini` · `groq` · `anthropic` |
| `DEFAULT_LAT`, `DEFAULT_LON` | `17.97`, `79.59` | Weather location when the phone denies location (Warangal) |

Model names change often. If a check says "model not found", look up the current name in the provider's docs and set it in `.env`.

## How the app behaves with keys

* **Speech recognition:** with a Sarvam key the app records with the microphone, detects silence itself (1.5 s), sends the audio to the API and gets the text plus the detected language. If Sarvam fails, it falls back to the browser engine for that turn.
* **Voice:** every spoken line goes to Bulbul; if the call fails it falls back to the browser voice. The 🐢 *Slower* button sends `pace=0.75`.
* **Language detection:** if a farmer speaks Hindi while Telugu is selected, the screen switches to Hindi. A language we do not support (for example Kannada) gets a polite "Telugu, Hindi, Tamil or an officer" reply.
* **LLM:** extra fields found by the LLM are merged only if they are in our canonical vocabulary. The decision trace shows "LLM extraction: added …".
* **Officer replies:** with an LLM key the officer can write in any language and it is translated into the farmer's language; without one the officer picks the reply language.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Footer still says `STT: browser` | Key not read. Check the file is named exactly `.env` (not `.env.txt`) in the same folder as `docker-compose.yml`, then `docker compose up -d --force-recreate api` |
| ❌ `HTTP 401` or `403` | Wrong or revoked key, or the key has no access to that product. Create a new key |
| ❌ `HTTP 429` | Rate-limited (Groq and Gemini free tiers are small). Wait a minute and retry |
| ❌ Sarvam `HTTP 402` | Out of Sarvam credits. Add credit in the dashboard; until then the browser voice is used |
| ❌ Sarvam TTS `HTTP 400` with a list of speakers | Speaker does not match the model. Set `SARVAM_SPEAKER_*` to a name valid for your `SARVAM_TTS_MODEL` (the app already retries with `bulbul:v3` + `priya`) |
| ❌ Gemini `model not found` | Model retired. Set `GEMINI_MODEL` to a current one from <https://aistudio.google.com/docs/models> |
| ❌ `network: ConnectError` | The container cannot reach the internet (proxy or firewall) |
| Voice works but no Telugu voice on a laptop | Expected without a Sarvam key: desktop Chrome often has no Telugu voice. Add the Sarvam key, or use an Android phone |
| Mic not asking for permission | Browsers allow the mic only on `localhost` or HTTPS. Use <http://localhost:8080> or an HTTPS deploy |

## Costs and risks (also in the deck)

Sarvam bills per usage and Gemini/Claude per token; check each provider's current pricing page before a launch. A key that runs out of credit never breaks the app: it silently falls back to the free browser engines.
