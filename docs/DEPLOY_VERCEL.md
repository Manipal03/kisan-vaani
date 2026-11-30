# Deploy on Vercel (optional live link)

The repo is ready for Vercel: `vercel.json` builds the React frontend (`frontend/dist`, served as static files) and runs the FastAPI backend as a serverless function (`api/index.py`, which imports `backend/main.py`). Nothing else changes: the same code runs under `docker compose`.

## Why one extra step: storage

Vercel functions have no persistent disk, so the officer desk (escalations, photos, replies) needs a small database. The app uses **Upstash Redis** automatically when `KV_REST_API_URL` and `KV_REST_API_TOKEN` are set, and SQLite otherwise. Without Redis the site still works, but cases may disappear between requests, so the noisy-field → officer → reply demo can be flaky. Add Redis (free tier is enough).

## Steps (about 5 minutes, dashboard only)

1. Go to <https://vercel.com/new> and **Import** the GitHub repo `Manipal03/kisan-vaani`. Or click: <https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FManipal03%2Fkisan-vaani>
2. Leave the settings as detected (Vercel reads `vercel.json`). Framework preset: **Other**.
3. Under **Environment Variables** add the optional keys you want live (all are optional, the site works without them):
   - `GEMINI_API_KEY` for the farm assistant chat, document and photo reading
   - `SARVAM_API_KEY` for Telugu, Hindi and Tamil speech
   - `GROQ_API_KEY` or `ANTHROPIC_API_KEY` as an alternative LLM
   - the other variables in `.env.example` keep their defaults
4. Click **Deploy**.
5. Add storage: project → **Storage** → **Create Database** → **Upstash Redis** (free) → **Connect to project**. Vercel adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you. Then **Deployments → Redeploy** once so the function picks them up.
6. Open the `.vercel.app` URL. Check `/api/health`, tap 🎬 Demo, and run the noisy-field demo then open `/officer`.

## Notes and limits

* **HTTPS:** Vercel serves HTTPS, which the browser microphone needs.
* **Request size:** serverless requests are limited to 4.5 MB. The app compresses photos before upload and the chat upload limit is 4 MB.
* **Timeouts:** functions are set to 60 seconds (`vercel.json`), enough for Gemini and Sarvam calls.
* **Keys stay in Vercel:** never commit a key. Variables you add in the dashboard are not in the repo.
* **Cold starts:** the first request after idle can take a few seconds.
* **Free-tier data:** Gemini's free tier may use prompts to improve Google products; use a paid project for real farmer data.
* **Same product:** the live link runs the same code as the repo, as the challenge requires.

## CLI alternative

```powershell
npm i -g vercel
vercel login
vercel --prod
```

Then add the environment variables and the Upstash Redis integration in the dashboard as above.
