# Kisan Vaani

## A voice-first crop advisor for India's smallholder farmers

Speak your crop problem in **Telugu, Hindi, Tamil or English** and hear a short spoken answer in the same language: what it likely is, what to do today, what to avoid. When it is not sure, a human extension officer replies by voice note. The farmer never types.

* Build for Bharat, Round 2 · Theme: Livelihoods and small business
* Builder: Sabhavat Manipal, SR University (solo)
* Code: https://github.com/Manipal03/kisan-vaani (public, MIT licence)
* Live link: https://kisan-vaani-six.vercel.app (same prototype as the repo)
* Run it yourself: `docker compose up --build`, then open http://localhost:8080 (no keys, no .env file needed)

---

## 1. The problem

**Smallholder farmers cannot get quick, trusted crop advice in their own language, at the moment a problem starts.**

* India has 146.45 million operational farm holdings, and 86.07% (126.06 million) are under two hectares. [Rajya Sabha reply, 16 Dec 2022, citing the 10th Agriculture Census 2015-16]
* Public extension is thin: about one extension worker for every 1,156 farmers nationally, ranging from 1 in 300 in Kerala to 1 in 2,000 in Rajasthan, against a recommended norm of about 1 in 750 for rainfed areas. [Indian Farming, ICAR, 2019; Hans India, 2018]
* The national Kisan Call Centre shows the demand and the bottleneck: about 17.5 million calls in three years (reported 2021), answered in 22 languages by tele-advisors (an ICAR study found up to about 85 calls a day per advisor in Tamil Nadu). [Ministry of Agriculture and ICAR sources]
* When no officer is reachable, the input shop is often the nearest advisor, and a shop earns when a spray is sold. A wrong or unneeded spray costs money, health and part of a season's income on a 1 to 3 acre plot.
* The farmer can describe the problem easily by voice. Typing, searching and forms do not work: many read slowly or not at all, hands are muddy, phones are low-cost Android on patchy 2G/3G.

---

## 2. Users

**Primary users: smallholder farmers (1 to 3 acres) in Telangana, starting around Warangal.**

* Telugu speakers who mix English words into speech ("spray", "fungicide").
* Warangal's main crops are cotton and chilli, with vegetables such as tomato on smaller plots. The pilot starts with tomato (a fast-cycle, disease-prone crop where a quick answer matters most) and also covers chilli and cotton. [SourceWatch Warangal profile, older data]
* In Telangana roughly nine in ten holdings are small or marginal (87% of farm households, 91.4% of holdings, depending on the brief), and agriculture employs about 47% of the workforce. [CSA India Telangana briefs, 2026]
* Then Telugu, Hindi and Tamil speaking farmers across 7 crops with specific advice (tomato, chilli, paddy, cotton, maize, groundnut, pulses) and 11 more with clearly labelled general advice (brinjal, okra, onion, potato, banana, sugarcane, wheat, mango, turmeric, coconut, cucumber).

**Second user: the extension officer** (KVK, state agriculture department, FPO field staff). They receive only the hard cases, each with transcript, photo, location and the app's own reasoning attached, and reply by voice-typing.

---

## 3. Solution, and why voice-first

**One screen, one big microphone.** The farmer taps once and speaks. The app answers in three short spoken sentences, shown as three icons:

* 🔍 what it likely is, with rain context from the local forecast and the past 3 days
* ✅ what to do today
* ⛔ what to avoid. It always says "follow the label, wear gloves" and never gives a pesticide name, dose or mixing ratio.

**Why voice is the product, not a feature:** it removes literacy, typing, keyboard-language and form barriers in one move, works with muddy hands, and matches how farmers already ask a neighbour or an officer. Buttons exist only for yes/no, repeat, slower, camera and "talk to an officer".

**Trust by design:** answers come only from a curated knowledge base. If the match is weak, the crop is unknown, most of the field is affected, or the farmer asks for a dose, the app says "I am not sure" and brings in a human.

---

## 4. What is built and working today (same as the repo, the video and the demo)

* **Pages:** Ask (voice), Farm assistant (Gemini chat that uses the farmer's own soil, NDVI, crop, location and live weather, with voice in and out), Crop library (27 problems, 4 languages, tap to hear), Field weather, About (with Scaler × Wispr Flow section and calls to action), System status (live providers and key test), Officer desk.
* **Farmer screen:** big microphone, language chips (Telugu default, Hindi, Tamil, English), transcript in the farmer's script with replay, 🔍 ✅ ⛔ reply card, Repeat, Slower (speech rate 0.75), Talk to an officer, camera, and an on-phone diary of past advice.
* **Reply detail:** how sure the app is (match score), why (the matched symptoms), local rain for the past and next 3 days, what to re-check tomorrow, when to call an officer.
* **Voice flow:** spoken greeting on first tap, auto-stop after 1.5 s of silence, at most 3 follow-up or confirmation questions, "Let me check" after 3 s, spoken yes/no (avunu/kaadu, haan/nahi, aamaa/illai), barge-in.
* **Knowledge base:** 27 demo entries (20 crop-specific and 7 any-crop), with every fixed spoken line pre-written in Telugu, Hindi and Tamil.
* **Officer desk (/officer):** urgent cases first, extracted fields and decision trace, photo, map link, one-tap quick replies in the farmer's language, and replies voice-typed with Wispr Flow. The farmer's phone polls every 5 s and plays the reply.
* **Failure paths:** noise, misheard, dialect word, silence, off-topic, weak network (offline queue), unsupported language or crop. All are demoable in one tap.
* **Runs with zero keys:** browser speech recognition and voices, a rules engine, Open-Meteo weather. Optional Sarvam voice and a Gemini, Groq or Claude key upgrade it. A built-in key checker tests them.

---

## 5. Demo flow

1. The farmer taps anywhere. A greeting is spoken in the chosen language.
2. The farmer taps the microphone and speaks. The transcript shows in the farmer's script.
3. The app extracts crop, symptom, plant part, onset, recent rain and spread. It asks at most 3 short questions in total, confirmations included.
4. A spoken answer arrives within seconds, followed by "Shall I repeat, or do you have another question?"
5. If unsure, the farmer says "yes" or taps to reach an officer. The officer sees the case on /officer and replies. The farmer's phone shows "Officer replied" and speaks it.

Three one-tap demo scenarios run the real pipeline for judges without a microphone, each with a step-by-step trace (transcript, extracted fields, knowledge-base score, weather, decision): Telugu tomato after rain, a Telugu-English chilli question about spraying, and a noisy field that ends in an officer escalation.

---

## 6. How it handles failure

* **Noise (confidence below 0.7):** asks the farmer to move away from the noise and retry. After a second failure it offers a photo or an officer.
* **Misheard (confidence 0.7 to 0.8):** echoes the crop and symptom back and asks "is that right?"
* **Unknown confidence (browsers often report 0):** decides from the knowledge-base match strength.
* **Uncertain dialect word:** confirms aloud ("you said the leaves curl upward, is that right?") before advising.
* **Mixed language:** accepts code-switching, keeps English terms, replies in the main language.
* **Silence:** prompts once after 6 s, then stops and shows the microphone.
* **Off-topic, unsupported language or crop:** says so kindly and offers Telugu, Hindi, Tamil or the officer.
* **Weak network:** saves the request on the phone, says "saved, will reply when the network returns", then sends and speaks the answer when back online. The app shell also loads offline.
* **Dose or mixing question, most of the field affected, low match:** never guesses; escalates to a human.

---

## 7. Architecture

* **Frontend:** React, Vite, TypeScript and Tailwind, mobile-first, served by nginx. A voice layer wraps the browser speech APIs. IndexedDB holds the offline queue. A service worker makes it installable.
* **Backend:** Python FastAPI with SQLite (escalations and photos in a Docker volume). One endpoint turns a transcript plus confidence into a decision: retry, confirm, ask, answer or escalate.
* **Understanding without keys:** a synonym map covering Telugu, Hindi, Tamil, English and romanised words feeds a rule-based extractor. Knowledge-base scoring is 0.3 crop + 0.5 symptom overlap + 0.2 plant part. An answer needs a score of at least 0.6, otherwise it escalates.
* **Optional upgrades:** Sarvam Saaras speech-to-text and Bulbul text-to-speech, and Gemini, Groq or Claude (any one) for field extraction, translating officer replies and photo notes. The LLM may only choose from our vocabulary. All advice text comes from the knowledge base.
* **Weather:** Open-Meteo, no key. If location is denied the app uses Warangal.
* **Replaceable providers:** every third party sits behind one small function, so any can be swapped without touching the logic. `/api/health` reports which providers are active and the screen footer shows it.
* **Deployment:** `docker compose up` starts two services (web on 8080, api on 8000). An optional single-container image supports one-click hosting.

---

## 8. Addressable market

* **Total addressable:** 126.06 million small and marginal farm holdings in India, of 146.45 million in total. [Agriculture Census 2015-16, Rajya Sabha reply]
* **Reach channel exists:** 886 million active internet users in India in 2024, of whom 488 million (55%) are in rural areas, and 98% of internet users have used Indic languages online. [IAMAI and Kantar, Internet in India 2024]
* **Serviceable now:** smallholders in Telugu, Hindi and Tamil speaking states growing the 18 crops covered by the knowledge base. In Telangana alone roughly nine in ten holdings are small or marginal, with an average operational holding of about 0.89 ha. [CSA India, 2026] The pilot sizes the district-level number with FPO membership lists.
* **Proof of demand:** the Kisan Call Centre already handles on the order of 5.8 million calls a year (17.5 million over three years, reported 2021) with human tele-advisors. Kisan Vaani answers the routine questions instantly and sends only hard cases to people.
* **Beachhead:** FPOs and KVK catchments around Warangal, then the rest of Telangana, then Tamil Nadu and Hindi-belt states using the same engine and new knowledge-base entries.

---

## 9. Unit economics and business model

**Cost to answer one question (list prices checked 30 Nov 2026):**

* Speech recognition: Sarvam Saaras at ₹30 per hour of audio, about ₹0.50 per minute, so a 30-second question costs about ₹0.25. [Sarvam pricing]
* Spoken reply: Sarvam Bulbul at about ₹10 to ₹30 per 10,000 characters depending on model (pages disagree for the newest model), so a 350-character reply costs about ₹0.35 to ₹1.05. [Sarvam pricing]
* Understanding: the rules engine is free. If the optional LLM is on, Gemini 3.5 Flash-Lite lists $0.30 input and $2.50 output per million tokens, a fraction of a rupee per question. [Google AI Studio pricing]
* **Total: roughly ₹1 per answered question with premium voice, and ₹0 on the keyless browser voices.** A farmer asking 10 questions in a season costs about ₹10.

**Revenue model:**

* **FPO and cooperative subscriptions per member per season** (an assumption to validate in the pilot, priced well above the roughly ₹10 per member service cost).
* **Government and agency programmes:** extension departments and KVKs pay per active farmer, as a force-multiplier for officers.
* **Partner channels:** agri-input dealers, buyers and insurers can offer the service to their customers. The app never names or recommends products, and nobody can pay to change advice.

---

## 10. Third-party dependencies: cost and availability risk

* **Browser Web Speech API (speech to text).** Cost: free. Risk: Chrome-centric, needs a network connection, quality varies by dialect. Fallback: Sarvam Saaras when a key is set; demo mode and the officer path when a browser has no speech recognition.
* **Browser speechSynthesis (text to speech).** Cost: free. Risk: Telugu and Tamil voices are often missing on desktop and present on Android. Fallback: Sarvam Bulbul when a key is set; otherwise the reply is shown as text with a "voice not available" note.
* **Sarvam Saaras and Bulbul (optional).** Cost: about ₹30 per audio hour and ₹10 to ₹30 per 10,000 characters. Risk: vendor uptime, rate limits and model renames (Saarika is already legacy). Fallback: automatic fall back to the browser engines on any error; model names are configurable.
* **Gemini, Groq or Claude (optional, any one).** Cost: per token; Groq and Gemini have free tiers; gpt-oss-120b on Groq lists $0.15 input and $0.60 output per million tokens. Risk: rate limits and model retirement (Gemini 2.5 Flash is scheduled to shut down on 1 Dec 2026; Groq retired its Llama models for free users in 2026). Fallback: the rules engine is the default; the app tries newer model names automatically.
* **Open-Meteo (weather).** Cost: free for non-commercial use under 10,000 calls a day; commercial plans start at roughly $29 a month for 1 million calls. [Open-Meteo terms and pricing] Risk: outage or a blocked network. Fallback: the reply uses only what the farmer said about rain.
* **Wispr Flow (officer side only).** Cost: Pro is $15 per user per month, or $12 per month billed yearly. [wisprflow.ai pricing] Risk: needs a desktop and a subscription. Fallback: it is OS-level dictation into a normal text box, so officers can simply type.
* **Hosting (optional live link).** Cost: free tier for a demo, paid for always-on. Risk: cold starts and an ephemeral disk on free tiers. Fallback: `docker compose up` runs anywhere; move SQLite to a managed database for production.

---

## 11. Go-to-market

1. **Pilot, months 0 to 3: Warangal.** Partner with Farmer Producer Organisations (FPOs) and Krishi Vigyan Kendras (KVKs), with PJTSAU extension officers reviewing the knowledge base and answering escalations. Success measures: advice accepted, repeat use, share of questions needing an officer, officer reply time, sprays avoided.
2. **Channels next:** WhatsApp voice notes and an IVR or missed-call line, so it works on feature phones with nothing to install. The same backend serves every channel.
3. **Revenue:** FPO and cooperative subscriptions; programme fees from extension departments; partner channels (dealers, buyers, insurers) that distribute the service without influencing advice.
4. **Government partnership:** position Kisan Vaani as a force-multiplier for extension officers, who see only the hard cases with transcript, photo and location already attached. Offer it alongside the Kisan Call Centre for overflow and after-hours questions.
5. **Trust:** answers are labelled as demo or general advice where applicable, reviewed by agronomists before launch, and never contain doses.

---

## 12. Roadmap and team

**Next 30 days:** agronomist review of the 27 knowledge-base entries; field test with 20 Warangal farmers; tune the synonym map on real Telangana speech; add crops and local disease names.

**Next 90 days (planned, not yet built):** WhatsApp and IVR channels; officer mobile view with push alerts; officer replies as recorded audio; privacy-safe usage analytics.

**Later:** multi-district knowledge base, price and weather alerts, more languages (Kannada, Marathi).

**Team:** solo builder Sabhavat Manipal, SR University. Built the app, the Telugu, Hindi, Tamil and English prompt set, the knowledge-base structure and this deck.

**Contact:** manipalsabhavat@gmail.com · LinkedIn https://www.linkedin.com/in/manipalsabhavat/ · X https://x.com/ManipalSabhavat · GitHub https://github.com/Manipal03

**Ask:** introductions to a Warangal FPO and a PJTSAU or KVK extension officer for the pilot.

---

## Sources

* Operational holdings and small-farmer share: Rajya Sabha unstarred question 258, 16 Dec 2022 (10th Agriculture Census 2015-16): https://rsdebate.nic.in/bitstream/123456789/735788/1/PQ_258_16122022_U1127_p134_p135.pdf
* Extension worker ratio: Indian Farming (ICAR), 2019: https://epubs.icar.org.in/index.php/IndFarm/article/download/86718/35479/221914 ; Hans India, 24 Jul 2018: https://thehansindia.com/posts/index/News-Analysis/2018-07-24/Reform-agri-extension-to-boost-ryots-income/400625
* Kisan Call Centre: Ministry of Agriculture mKisan: https://mkisan.gov.in/Home/AboutKCC ; call totals as reported in a 2021 official report and an ICAR study on tele-advisor workload (figures as reported, rounded)
* Telangana agriculture: CSA India briefs, 2026: https://csa-india.org/wp-content/uploads/2026/04/220426-Information-Brief_Telangana-Agriculture.pdf ; Warangal crops: https://sourcewatch.org/index.php/Agriculture_in_Warangal,_India (older data)
* Internet users: IAMAI and Kantar, Internet in India 2024: https://www.iamai.in/sites/default/files/research/Kantar_%20IAMAI%20report_2024_.pdf
* Sarvam pricing: https://docs.sarvam.ai/api/getting-started/pricing
* Google Gemini pricing: https://aistudio.google.com/docs/pricing
* Open-Meteo terms: https://open-meteo.com/en/terms
* Wispr Flow pricing: https://wisprflow.ai/pricing
* Prices and terms are vendor list prices as read on 30 Nov 2026 and may change.
