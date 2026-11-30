# Demo video plan: prompt, captions and narration

Target length 2:45 (limit 3:00). Everything on screen is the real running app. Only the intro and outro are motion graphics.

## The exact `/brag` prompt (for the intro and outro)

Paste this in Claude Code, inside the project folder:

```
/brag --tone cinematic --format landscape --duration 12 --title "Kisan Vaani" Make a 12-second launch intro for Kisan Vaani, a voice-first crop advisor for Indian smallholder farmers (Telugu, Hindi, Tamil, English). Hook in the first 2 seconds: "Spots on the leaves. The officer is hours away. Typing is not an option. Speaking is." Then reveal the name Kisan Vaani with the line "Say what is wrong with your crop. Hear what to do today." Show real product copy: the three icons (problem, do today, avoid) and the four language chips. Green and amber palette, kinetic captions, readable holds, soft generated music, no copyrighted music. End on the live URL https://kisan-vaani-six.vercel.app
```

For the outro, run it again with `--duration 12` and: "Outro for Kisan Vaani. Line: Advice in his language. A human behind it. Show kisan-vaani-six.vercel.app, github.com/Manipal03/kisan-vaani, 'Build for Bharat · Scaler × Wispr Flow', and 'Built solo by Sabhavat Manipal, SR University'."

(`video/make_video.py` already builds an equivalent intro and outro itself, so the `/brag` clips are optional upgrades.)

## Timeline, captions and narration

| Time | On screen (real app) | Big caption | Subtitle | Voice |
|---|---|---|---|---|
| 0:00 to 0:12 | Animated intro | Spots on the leaves. The officer is hours away. Typing is not an option. **Speaking is.** → Kisan Vaani | | Narrator: "A tomato farmer in Warangal sees spots on his leaves. The officer is hours away. Typing is not an option. Speaking is. This is Kisan Vaani." |
| 0:12 to 0:56 | `/?demo=tomato` | Speak. In **Telugu**. → A spoken answer. **Three icons.** → It shows **its working.** | Farmer (Telugu): "My tomato leaves have brown spots with yellow rings, after the rain." Then the app's spoken lines | Farmer's Telugu voice (replace with your own live clip), the app's Telugu reply, then the narrator: "Spoken back in Telugu: what it is, what to do today, and what to avoid. With how sure it is, why, and the local rain. And never a dose: always follow the label." |
| 0:57 to 1:26 | `/?demo=chilli` | Mixed language? **No problem.** | "Chilli leaves are curling, tiny white insects. Should I spray?" then the safety line | Farmer (Telugu with English words), the app's safety line |
| 1:27 to 2:11 | `/?demo=noisy`, then `/officer`, then the farmer screen | A **noisy** field. → The **officer desk.** → Back on the **farmer's phone.** | "I saw your photo. Do not spray anything yet. I will visit your field tomorrow morning." | Narrator describes the retry and escalation; the officer's reply is typed word by word (voice typing with Wispr Flow), then spoken in Telugu |
| 2:11 to 2:31 | `/chat` with the sample farm | A **farm assistant** that knows your farm. | | Narrator: "A Gemini farm assistant knows your soil, crop, NDVI and live weather. Type slash upload to add a soil report." |
| 2:32 to 2:45 | Animated outro | Advice in **his language.** A human behind it. + live URL, GitHub, Build for Bharat · Scaler × Wispr Flow, builder credit | | Narrator: "Kisan Vaani. Advice in his language, in his hands, with a human behind it. Live now." |

Chips shown beside the phone: 🎤 Voice in · 🔤 Transcript in his script · 🔍 Likely problem · ✅ Do today · ⛔ Avoid · 🎯 How sure · 🧩 Why · 🌧 Real rain data · 🧤 Follow the label · 🔊 Noise detected · 👨‍🌾 Escalates to an officer · 🎙 Voice-typed with Wispr Flow · ⚡ One-tap quick replies · 📎 /upload a soil report.

## Honest note about the voices

The farmer's Telugu line, the app's spoken replies and the narrator are Sarvam AI voices (the same voice the app uses). The challenge asks the video to show live voice. To make that literal, record **one** live Telugu sentence on the live site yourself, save it as `video/farmer_live.wav`, and rebuild (below). The UI shown is always the real app.

## Rebuild

```powershell
# clean demo instance of the app (empty officer desk), same images
docker compose -p kvvideo -f docker-compose.yml -f video/docker-compose.video.yml up -d --no-build
python video/make_video.py tts       # voices
python video/make_video.py capture   # records the real app, about 3 minutes
python video/make_video.py encode    # mixes voices and music, writes video/out/Kisan-Vaani-Demo.mp4
```
