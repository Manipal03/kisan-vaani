# Kisan Vaani: launch / demo video (2:45)

Format: landscape 1920x1080, H.264 + AAC. Palette: deep green `#052e16`, leaf green `#16a34a`, amber `#f59e0b`.
Structure: motion-graphics intro, the real running app (never a mock-up), motion-graphics outro.
Built by `video/make_video.py` (headless browser records the real app, Sarvam voices, generated ambient music, ffmpeg mix).

| Time | Scene | On-screen text | Motion | Voice |
|---|---|---|---|---|
| 0:00 to 0:12 | Hook + reveal | "Spots on the leaves." / "The officer is hours away." / "Typing is not an option." / **"Speaking is."** then logo, "Say what is wrong with your crop. Hear what to do today.", four language chips | Kinetic captions pop in and out, logo scales in | Narrator: "A tomato farmer in Warangal sees spots on his leaves. The officer is hours away. Typing is not an option. Speaking is. This is Kisan Vaani." |
| 0:12 to 0:56 | Live Telugu query (`/?demo=tomato`) | "Speak. In Telugu." then "A spoken answer. Three icons." then "It shows its working." with chips | Real app in a phone frame, chips stagger in, subtitles | Farmer (Telugu), the app's Telugu reply, narrator on confidence, local rain data and "never a dose, follow the label" |
| 0:57 to 1:26 | Code-mixed chilli (`/?demo=chilli`) | "Mixed language? No problem." | Same phone frame | Farmer (Telugu with English words), app's safety line |
| 1:27 to 2:11 | Noisy field, officer desk, farmer hears the reply | "A noisy field." then "The officer desk." then "Back on the farmer's phone." | Phone changes to desktop frame and back, officer reply typed word by word (Wispr Flow voice-typing label) | Narrator on retry and escalation; officer reply spoken in Telugu |
| 2:11 to 2:31 | Farm assistant (`/chat`) | "A farm assistant that knows your farm." | Phone frame, answer with "used" chips | Narrator: Gemini assistant knows soil, crop, NDVI and live weather; `/upload` a soil report |
| 2:32 to 2:45 | Outro | "Advice in his language. A human behind it." `kisan-vaani-six.vercel.app`, `github.com/Manipal03/kisan-vaani`, "Build for Bharat · Scaler × Wispr Flow", "Built solo by Sabhavat Manipal, SR University" | Lines pop in one by one | Narrator: "Kisan Vaani. Advice in his language, in his hands, with a human behind it. Live now." |

Honest note: the farmer, app and narrator voices are Sarvam AI voices (the same voice the app uses). The UI is the real app. To use a literal live clip, save a recording as `video/farmer_live.wav` and re-run `python video/make_video.py encode`.
