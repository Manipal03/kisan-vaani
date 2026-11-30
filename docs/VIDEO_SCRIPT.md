# Demo video script (target 2:50, hard limit 3:00)

**Upload to YouTube as public or unlisted** (Vimeo and Google Drive links are rejected). The limit is 3 minutes, so aim for 2:50 and check the final length. Show the product working, with live voice at least once. Say only what the app really does: the deck, code, video and app must describe the same product.

## Before you record (10 minutes, do it twice)

1. `docker compose up --build`, wait for it to settle, open <http://localhost:8080> in **Chrome** on your laptop. Put the officer dashboard (<http://localhost:8080/officer>) in a second window beside it.
2. **Check voices.** Tap the Telugu chip. If you hear Telugu, good. If the footer shows "voice not available", either record on an **Android phone** with Chrome (Telugu voice usually present; screen-record it) or set `SARVAM_API_KEY` in `.env` and rebuild so Bulbul speaks.
3. **Headphones on** to avoid the laptop speaker leaking into the mic. Leave *voice barge-in* off on desktop.
4. Allow microphone and location when asked. Tap anywhere once so the greeting is out of the way before you record.
5. Dictation: keep Wispr Flow running, and click into the officer textarea before you speak into it.
6. Do a full dry run. If live speech recognition misbehaves on the day, use the Demo scenarios for that scene and say so in the voice-over.

## Script

| Time | On screen | Say / do |
|---|---|---|
| **0:00 to 0:12** Hook | Phone or browser, farmer screen, big mic | "A tomato farmer in Warangal sees brown spots after the rain. The nearest officer is hours away and the shop will sell him whatever he stocks. He can't type this into an app. But he can say it. This is Kisan Vaani." |
| **0:12 to 0:55** Live Telugu query | Tap anywhere (greeting plays in Telugu). Tap the mic and **say in Telugu**: "టమాటా ఆకుల మీద గోధుమ రంగు మచ్చలు ఉన్నాయి, చుట్టూ పసుపు రింగులు, వర్షం తర్వాత వచ్చాయి" | Let the transcript appear in Telugu script. The 🔍 ✅ ⛔ card appears and is spoken: early blight, with the rain context. Point at each icon, then scroll to *How sure I am* and *Why I think so* (matched symptoms and local rain). Open the **🔎 How I decided** trace: transcript → fields → KB score 1.00 → weather → decision. "Short, spoken, in his language. It says what to do today and what to avoid, and it never gives a dose: follow the label, wear gloves." Tap 🐢 Slower once. |
| **0:55 to 1:20** Code-mixed chilli (optional 5 s: tap Demo → More → brinjal to show it works for any crop) | Tap 🎬 Demo → **Chilli: Telugu-English mix** (or say it live: "mirchi pantalo aakulu mudatha padutunnayi, chinna white purugulu unnayi, spray cheyyala?") | "Farmers mix English words into Telugu, and ask about spraying. It understands the mix, finds leaf curl with whitefly, and because he asked about spraying it adds a safety line: no dose, read the label, wear gloves, ask your shop or officer." Point at the safety line. |
| **1:20 to 2:20** Noise → officer → Wispr Flow → farmer hears it | Tap 🎬 Demo → **Noisy field** | "Now a noisy field. Confidence is low, so it asks him to move away from the noise. It fails again, so instead of guessing it offers a photo or an officer." The escalation is created. Switch to the **/officer** window: the new case shows time, language, transcript, the reason, and what the app understood. Tap a ⚡ quick reply to show the one-tap option, then continue. Click the textarea, **dictate with Wispr Flow** (hold the hotkey and speak): "Mee aakulanu choosanu, repu udayam maa office ki phone cheyyandi, nenu polam daggariki vastanu." Point at the label "Voice-typed with Wispr Flow". Pick the reply language, click **Send voice note**. Switch back to the farmer window: within 5 s the **🎙 Officer replied** bubble appears and is spoken. "The officer never types. Wispr Flow turns speech into the reply, and the farmer hears it in his own language." |
| **2:20 to 2:35** Offline queue | Footer: tick **simulate offline**. Tap 🎬 Demo → **Weak network**. | "Patchy 2G? The request is saved on the phone, it says 'saved, will reply when the network returns'." Untick simulate offline. The reply arrives and is spoken. |
| **2:35 to 2:50** Close (end on the /about page: scroll to the Scaler × Wispr Flow section) | Farmer screen, then the README architecture or the footer showing "STT: browser · AI: rules" | "It runs from one command, `docker compose up`, with no keys: browser speech, a rules engine and a curated knowledge base. Add a Sarvam or Gemini key and the same flow gets better voices and language understanding. Kisan Vaani: advice in his language, in his hands, with a human behind it when it matters." |

## Tips

* One take per scene; trim in a basic editor. Keep the browser zoom at 100% and the window narrow (phone-like) so text is readable.
* Say the on-screen result out loud, in case the audio of the spoken Telugu reply is not captured clearly.
* Add the repo URL and the live link (https://kisan-vaani-six.vercel.app) in the video description.
* If a live scene fails, cut to the Demo button for that scene: the scenarios run the same pipeline.
