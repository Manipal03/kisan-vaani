# Kisan Vaani: pitch deck content (text only, ~10 slides)

Turn each section into one slide of the PDF. Judges read only the text, so every slide carries its full message. **Every statistic is tagged `[VERIFY]`: check it against a source and cite it, or delete it, before you export.**

---

## Slide 1. Title

**Kisan Vaani (కిసాన్ వాణి)**
A voice-first crop advisor. Speak your crop problem in Telugu, Hindi or Tamil, hear the answer in the same language. Unsure cases go to a human extension officer.

Build for Bharat, Round 2 · Theme: Livelihoods and small business
Solo builder: Sabhavat Manipal, SR University
Repo: `<your GitHub URL>` · Live link (optional): `<your Render URL>`

---

## Slide 2. The problem

Smallholder farmers cannot get quick, trusted crop advice in their own language.

* India's farmers are overwhelmingly small and marginal: about 86% hold under 2 hectares. `[VERIFY: Agriculture Census 2015-16]`
* Extension officers are stretched thin: public extension staff cover on the order of a thousand farm families each. `[VERIFY: cite a recent figure or delete]`
* In that gap, the input-shop owner becomes the advisor, and the sale of a spray is the incentive. Wrong or unneeded sprays cost money, health and yield. `[VERIFY: cite a study on dealer-driven pesticide advice or delete]`
* One bad call on a 1 to 3 acre tomato plot can wipe out a season's income, and a tomato crop can turn within days of the first symptom. `[VERIFY]`
* The farmer can describe the problem easily by voice. Typing, searching and forms do not work: many read slowly or not at all, hands are muddy, phones are low-cost Android on patchy 2G/3G.

---

## Slide 3. Users

**Primary (pilot): tomato growers around Warangal, Telangana.** 1 to 3 acres, Telugu speakers who mix in English words ("spray", "fungicide"). `[VERIFY: tomato area and grower count for the district from horticulture department data]`

**Then:** Telugu, Hindi and Tamil speaking farmers growing any crop. Crop-specific advice for tomato, chilli, paddy, cotton, maize, groundnut and pulses; clearly labelled general advice for brinjal, okra, onion, potato, banana, sugarcane, wheat, mango, turmeric, coconut and more; everything else goes to an officer.

**Scale:** India's roughly 86% small and marginal farmers `[VERIFY]` and about 100 million operational holdings `[VERIFY]`.

**Second user: the extension officer** (KVK / state agriculture department / FPO field staff). They get a queue of the cases the app could not settle, with the transcript, photo, crop and location, and reply by voice note.

---

## Slide 4. Solution, and why voice-first

**One screen, one big microphone.** The farmer taps once and speaks. They hear three short sentences:

* 🔍 what it likely is (with rain context from the weather forecast and the past 3 days)
* ✅ what to do today
* ⛔ what to avoid (always "follow the label, wear gloves", never a pesticide dose)

**Why voice is the product, not a feature:** it removes literacy, typing, language-keyboard and form barriers in one move; it works with muddy hands; it matches how farmers already ask neighbours and officers. Buttons exist only for yes/no, repeat, slower, officer and camera.

**Trust by design:** answers come only from a curated knowledge base. If the match is weak, the crop is unknown, most of the field is affected, or the farmer asks for a dose, the app says "I am not sure" and brings in a human.

---

## Slide 4b. What makes it different (add to slide 4 or as its own slide)

* **Natural spoken Telugu, Hindi and Tamil**, written for the ear: every fixed line is pre-written, none machine-translated on the fly.
* **Shows its working:** how sure, why (matched symptoms), local rain, what to re-check, when to call an officer. Judges can open a full decision trace.
* **Knows its limits:** escalates instead of guessing, with transcript, photo, location and its own reasoning attached for the officer.
* **Safe by construction:** no pesticide names or doses anywhere; the LLM can never write advice.
* **Built for poor networks:** offline-capable installable app, offline queue, on-phone diary.
* **Officer desk:** urgent-first, one-tap quick replies in the farmer's language, voice-typed with Wispr Flow.

---

## Slide 5. Demo flow

1. Farmer taps anywhere → spoken greeting in Telugu (default), Hindi or Tamil.
2. Farmer taps the mic and speaks. Auto-stop after 1.5 s of silence. Transcript shows in the farmer's script.
3. App extracts crop, symptom, plant part, onset, rain, spread. At most 3 short spoken questions per conversation, confirmations included.
4. Reply within seconds: 🔍 ✅ ⛔ card plus the spoken version. "Shall I repeat, or do you have another question?"
5. If unsure: "Talk to an extension officer". Officer sees it on `/officer`, replies by voice-typing (Wispr Flow) into a text box. The farmer's phone shows "🎙 Officer replied" and speaks it.

Three one-tap demo scenarios (tomato after rain; Telugu-English chilli with a spray question; noisy field to officer) run the real pipeline with a step-by-step trace: transcript → extracted fields → KB score → weather → decision.

---

## Slide 6. How it handles failure

Every failure path is built and demoable:

| Failure | Behaviour |
|---|---|
| Noise (confidence < 0.7) | Asks to move away from the noise and retry; after a second failure offers photo-only or the officer |
| Misheard (0.7 to 0.8) | Echoes crop + symptom back and asks "is that right?" |
| Unknown confidence (Web Speech returns 0) | Decides from KB match strength |
| Uncertain dialect word | Confirms aloud before advising |
| Mixed language | Accepts code-switching, keeps English terms, replies in the main language |
| Silence | Prompts once after 6 s, then stops and shows the mic |
| Off-topic, unsupported language or crop | Says so kindly; offers supported languages or the officer |
| Weak network | Saves to IndexedDB, says "saved", sends and speaks the reply when the network returns |
| Dose or mixing question, most of field affected, low match | Never guesses; escalates to a human |

---

## Slide 7. Architecture

* **Frontend:** React + Vite + TypeScript + Tailwind, mobile-first, served by nginx. Voice-first UI, IndexedDB offline queue.
* **Backend:** Python FastAPI, SQLite (escalations and photos in a Docker volume).
* **Keyless by default:** browser Web Speech for speech to text, browser `speechSynthesis` for text to speech, rule-based extractor with a Telugu/Hindi/Tamil/English/romanised synonym map, KB scoring (0.3 crop + 0.5 symptoms + 0.2 plant part, with a general any-crop tier), Open-Meteo for rain. `docker compose up` needs no keys.
* **Optional upgrades:** Sarvam Saarika and Bulbul for Indian-language speech; Gemini or Claude for field extraction, officer-reply translation and photo notes. The LLM may only pick from our canonical terms; all advice text comes from the KB.
* **Every provider sits behind one small function**, so any can be swapped. `/api/health` reports which providers are active and the UI footer shows it.

(Insert the Mermaid diagram from the README as an image.)

---

## Slide 8. Third-party dependencies, cost and availability risk

| Dependency | Cost | Availability risk | Fallback in the app |
|---|---|---|---|
| Browser Web Speech API (STT) | Free | Chrome-centric, needs a network connection (audio goes to the vendor's servers), quality varies by dialect | Sarvam Saarika if key set; **Demo mode** and the officer path if the browser has no speech recognition |
| Browser `speechSynthesis` (TTS) | Free | Telugu and Tamil voices often missing on desktop, usually present on Android | Sarvam Bulbul if key set; otherwise reply text is shown with a "voice not available" note |
| Sarvam Saarika / Bulbul (optional) | Paid, per audio minute or characters `[VERIFY current pricing]` | Third-party uptime and rate limits; strong Indian-language quality | Auto-fallback to the browser engines on any error |
| Gemini / Claude (optional) | Per-token `[VERIFY current pricing]` | Rate limits, model deprecations, latency | Rules-based extractor and KB (the default); officer replies typed in the farmer's language |
| Open-Meteo | Free for non-commercial use; commercial plan needed at scale `[VERIFY terms]` | Outage or blocked network | Reply uses only what the farmer said about rain; no crash |
| Wispr Flow (officer side) | Subscription per officer seat `[VERIFY pricing]` | Desktop/OS dependency | It is OS-level dictation into a normal textarea, so officers can also just type |
| Hosting (Render/Railway, optional) | Free tier for demo, paid for always-on | Cold starts, ephemeral disk on free tier | `docker compose up` anywhere; move SQLite to a managed database for production |

---

## Slide 9. Go-to-market

1. **Pilot (months 0 to 3):** tomato growers around Warangal, through Farmer Producer Organisations (FPOs) and Krishi Vigyan Kendras (KVKs), with PJTSAU extension officers reviewing the knowledge base and answering escalations. Measure: advice accepted, repeat use, escalation rate, officer reply time, sprays avoided.
2. **Channels next:** WhatsApp voice notes and an IVR / missed-call line, so it works on feature phones and without installing anything. The same backend serves all channels.
3. **Revenue:** (a) FPO and cooperative subscriptions per member; (b) agri-input dealers and manufacturers who pay to have advice and, only after verification, label-based product guidance shown, with a no-pay-for-diagnosis rule to keep advice neutral; (c) crop-insurance and buyer partners who value early problem reports. `[VERIFY willingness to pay with 10 FPOs]`
4. **Government extension partnership:** position as a force-multiplier for officers, who see only the hard cases with transcript, photo and location already attached.

---

## Slide 10. Roadmap, and team

**Next 30 days:** agronomist review of the 27 KB entries; field test with 20 Warangal farmers; tune synonym map with real Telangana speech; add crops and local disease names.
**Next 90 days:** WhatsApp and IVR channels; officer mobile view and push alerts; officer replies as real recorded audio; usage analytics (privacy-safe).
**Later:** multi-district KB, price and weather alerts, more languages (Kannada, Marathi), government extension partnership.

**Team:** solo, Sabhavat Manipal, SR University. Built the app, the Telugu/Hindi/Tamil prompt set, the knowledge base structure and this deck.
**Ask:** introductions to a Warangal FPO and a PJTSAU/KVK extension officer for the pilot.
