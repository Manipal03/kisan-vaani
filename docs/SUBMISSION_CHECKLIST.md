# Round 2 submission checklist (checked against the official FAQ)

**Deadline: 30 Nov, 11:59 pm IST. Submit is final.** After you click Submit the links and the deck are checked within about a minute; if something fails the entry goes back to draft and you get an email, so **submit at least 30 minutes early**. A draft that is never submitted is submitted automatically at the deadline.

## What the judges score (from the FAQ) and where we answer it

| Criterion | Where it is addressed |
|---|---|
| How many people the problem affects, how pressing, how you reach them | Deck slides 1, 2, 8, 11. 146.45 M holdings, 86.07% small or marginal, extension ratio, Kisan Call Centre volume, all cited |
| Truly voice-first | Farmer screen is one microphone button; input is only by voice. Buttons are only confirm / repeat / slower / camera / officer. Demo mode injects transcripts into the same voice pipeline |
| Working build and code you wrote | `docker compose up --build` from a clean clone with no `.env` and no keys. 7 smoke tests: `docker compose run --rm api python -m pytest -q` |
| Deck, code, video and app describe the same product | Deck slide 4 lists exactly what is built; the video script uses only demo scenarios that exist in the app; roadmap items are marked "planned, not yet built" |
| Deployed link (small bonus) | Optional: `render.yaml` + root `Dockerfile` (see README) |

## Required items

| Requirement from the FAQ | Status |
|---|---|
| Public GitHub repo, stays public until Round 2 results (until Round 3 ends if shortlisted) | ✅ https://github.com/Manipal03/kisan-vaani . **Do not make it private.** |
| Starts with `docker compose up` and shows the main screen with no `.env` and no keys | ✅ verified from a clean clone |
| `.env.example` lists every variable with placeholders; no real keys committed | ✅ `.env` is in `.gitignore`; features without a key show "key not set" |
| Pitch deck PDF, at most 30 pages and 10 MB, text is what is read | ✅ `docs/Kisan-Vaani-Pitch-Deck.pdf`: 14 pages, about 190 KB, all real text |
| Deck covers problem and solution, addressable market, third-party dependencies with cost or availability risk, go-to-market | ✅ slides 1 to 3, 8 and 9, 10, 11 |
| YouTube demo, public or unlisted, at most 3 minutes (Vimeo and Drive are rejected) | ⬜ **you**: record with `docs/VIDEO_SCRIPT.md` (target 2:50), upload to YouTube |
| Live link (optional) | ✅ https://kisan-vaani-six.vercel.app (Vercel, Upstash Redis for the officer desk; all checks passed) |

## Before you click Submit (10 minutes)

1. Open the repo URL in a **private/incognito window**: it must load without signing in, and the README must show.
2. Fresh clone test (optional but best):
   ```powershell
   git clone https://github.com/Manipal03/kisan-vaani.git $env:TEMP\kv-test
   cd $env:TEMP\kv-test
   docker compose up --build
   ```
   Open http://localhost:8080 and tap 🎬 Demo. Stop it with Ctrl+C, then `docker compose down -v`.
3. Open the YouTube link in an incognito window: it plays, is public or unlisted, and the length is under 3:00.
4. Open the deck PDF from your device: 14 pages, text selectable.
5. Put the repo URL (and live link if any) in the video description and on the deck's first slide (already there for the repo).
6. Submit. Watch your email for about 5 minutes in case a check fails.

## If you change the deck

Edit `docs/DECK.md`, then rebuild the PDF (needs `pip install markdown pypdf` and Edge or Chrome):

```powershell
python docs/build_deck.py
```

The script checks that every slide fits on its own page.
