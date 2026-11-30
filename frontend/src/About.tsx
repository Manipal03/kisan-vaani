import { AUTHOR, CROP_EMOJI, Link, PILOT_URL, Page, REPO, WORK_URL, useLang } from "./nav";

const FAQ: [string, string][] = [
  ["Does it give pesticide names or doses?", "Never. Every answer says to follow the label and wear gloves. Dose or mixing questions are handed to a human extension officer."],
  ["Can I trust the advice?", "The knowledge base is demo data written from general public extension knowledge, and every answer shows how sure it is and why. When it is not sure, it says so and brings in an officer. Agronomist review comes before any real pilot."],
  ["Does it work without internet?", "The app loads offline and saves your question on the phone. When the network returns it sends the question and speaks the answer. Speech recognition itself needs a connection."],
  ["Which languages and crops?", "Telugu, Hindi, Tamil and English. Seven crops have specific advice (tomato, chilli, paddy, cotton, maize, groundnut, pulses) and eleven more get clearly labelled general advice."],
  ["Who sees my data?", "Your diary stays on your phone. A photo and transcript are stored only if you ask for an officer, so the officer can answer you."],
  ["How do I run it myself?", "Install Docker, then run docker compose up --build and open http://localhost:8080. No keys are needed."],
];

export default function About() {
  const [lang] = useLang();
  const ext = "inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 text-lg font-extrabold shadow active:scale-95";
  return (
    <Page title="About Kisan Vaani" subtitle="Voice-first crop advice for India's smallholder farmers" lang={lang} wide>
      {/* hero */}
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-green-900 via-green-800 to-emerald-600 p-6 text-white shadow-xl sm:p-10">
        <div className="text-sm font-bold uppercase tracking-widest text-green-200">కిసాన్ వాణి · किसान वाणी · கிசான் வாணி</div>
        <h2 className="mt-2 text-3xl font-extrabold leading-tight sm:text-5xl">Say what is wrong with your crop.<br />Hear what to do today.</h2>
        <p className="mt-3 max-w-2xl text-lg text-green-50">Speak in Telugu, Hindi, Tamil or English and get a short spoken answer: what it likely is, what to do, what to avoid. When it is not sure, a human extension officer replies by voice note. The farmer never types.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link to="/?demo=tomato" className={`${ext} bg-amber-400 text-green-950`}>🎬 Try the live demo</Link>
          <Link to="/" className={`${ext} bg-white text-green-900`}>🎤 Open the voice app</Link>
          <a href={REPO} target="_blank" rel="noreferrer" className={`${ext} bg-white/15 ring-1 ring-white/60`}>⭐ View on GitHub</a>
          <a href={WORK_URL} className={`${ext} bg-white/15 ring-1 ring-white/60`}>✉️ Work with me</a>
        </div>
        <div className="mt-4 text-sm font-semibold text-green-100">Built solo by <b>{AUTHOR.name}</b>, {AUTHOR.uni}</div>
        <div className="mt-4 flex flex-wrap gap-2 text-sm font-bold text-green-100">
          {["tomato", "chilli", "paddy", "cotton", "maize", "groundnut", "pulses", "brinjal", "okra", "onion", "potato", "banana", "mango", "coconut"].map((c) => (
            <span key={c} className="rounded-full bg-white/15 px-3 py-1">{CROP_EMOJI[c]} {c}</span>
          ))}
        </div>
      </section>

      {/* problem */}
      <section>
        <h2 className="mb-3 text-2xl font-extrabold text-green-950">The problem</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {[["126 million", "small and marginal farm holdings, 86% of all holdings in India", "Agriculture Census 2015-16"],
            ["1 in 1,156", "farmers per extension worker nationally, against a norm of about 1 in 750", "Indian Farming, ICAR, 2019"],
            ["17.5 million", "Kisan Call Centre calls in three years, handled by human tele-advisors", "Reported 2021"]].map(([n, t, s]) => (
            <div key={n} className="rounded-3xl bg-white p-5 shadow ring-1 ring-slate-200">
              <div className="text-3xl font-extrabold text-green-800">{n}</div>
              <div className="mt-1 text-slate-800">{t}</div>
              <div className="mt-2 text-xs text-slate-500">{s}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-lg text-slate-700">A farmer sees spots on tomato leaves. The nearest officer is far away, typing is not an option, and a wrong spray costs a season's income. Speaking is the one thing every farmer can do.</p>
      </section>

      {/* how it works */}
      <section>
        <h2 className="mb-3 text-2xl font-extrabold text-green-950">How it works</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          {[["🎤", "1. Speak", "Tap the big microphone and describe the problem in your language. A photo helps too."],
            ["🔎", "2. It checks", "Crop, symptom, plant part, onset, recent rain and spread are matched against the knowledge base."],
            ["🔊", "3. You hear", "Three short sentences: 🔍 problem, ✅ do today, ⛔ avoid. Always: follow the label, wear gloves."],
            ["👨‍🌾", "4. Human backup", "Not sure, or a dose question? An extension officer replies by voice and you hear it on your phone."]].map(([i, t, d]) => (
            <div key={t} className="rounded-3xl bg-white p-5 shadow ring-1 ring-slate-200">
              <div className="text-4xl">{i}</div><div className="mt-1 text-xl font-extrabold">{t}</div><div className="mt-1 text-slate-700">{d}</div>
            </div>
          ))}
        </div>
      </section>

      {/* different */}
      <section>
        <h2 className="mb-3 text-2xl font-extrabold text-green-950">Built to be trusted</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {[["🧠", "Shows its working", "How sure it is, which symptoms it matched, local rain, what to re-check tomorrow, when to call an officer."],
            ["🛡️", "Safe by construction", "No pesticide names, doses or mixing ratios exist in the data. An LLM, if used, can only pick from our vocabulary."],
            ["🙋", "Knows its limits", "Weak match, unknown crop, whole field affected or a dose question all go to a human, with the case already summarised."],
            ["📴", "Made for bad networks", "Installable, works offline, queues questions and answers when the network returns."],
            ["🗣️", "Natural local speech", "Every fixed line is pre-written in Telugu, Hindi, Tamil and English, not machine-translated on the fly."],
            ["🌐", "Works for any crop", "Specific advice for 7 crops, clearly labelled general advice for 11 more."]].map(([i, t, d]) => (
            <div key={t} className="rounded-3xl bg-white p-5 shadow ring-1 ring-slate-200">
              <div className="text-3xl">{i}</div><div className="mt-1 text-lg font-extrabold">{t}</div><div className="mt-1 text-slate-700">{d}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Scaler x Wispr Flow */}
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-900 via-violet-800 to-fuchsia-700 p-6 text-white shadow-xl sm:p-10">
        <div className="text-sm font-bold uppercase tracking-widest text-violet-200">Build for Bharat · Scaler × Wispr Flow</div>
        <h2 className="mt-2 text-3xl font-extrabold leading-tight sm:text-4xl">Voice for the farmer. Voice for the officer.</h2>
        <p className="mt-3 max-w-3xl text-lg text-violet-50">
          Kisan Vaani is a Round 2 entry in the Build for Bharat challenge, where the main task is done by speaking. The farmer speaks to the app. The extension officer answers by voice-typing with <b>Wispr Flow</b> straight into the reply box, in any language, hands-free in the field. The farmer then hears that reply in their own language.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <a href="https://wisprflow.ai" target="_blank" rel="noreferrer" className={`${ext} bg-white text-violet-900`}>🎙 Get Wispr Flow</a>
          <Link to="/officer" className={`${ext} bg-amber-400 text-violet-950`}>👨‍🌾 See the officer desk</Link>
          <a href={PILOT_URL} target="_blank" rel="noreferrer" className={`${ext} bg-white/15 ring-1 ring-white/60`}>🤝 Request a pilot</a>
        </div>
        <p className="mt-4 text-xs text-violet-200">An independent entry built for the challenge. Not an official product of Scaler or Wispr Flow.</p>
      </section>

      {/* the builder */}
      <section className="overflow-hidden rounded-3xl bg-white p-6 shadow ring-1 ring-slate-200 sm:p-8">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-green-700 to-emerald-500 text-3xl font-extrabold text-white shadow">SM</div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold uppercase tracking-widest text-slate-500">Meet the builder</div>
            <h2 className="text-2xl font-extrabold text-green-950">{AUTHOR.name}</h2>
            <div className="text-slate-600">{AUTHOR.uni} · solo entry, Build for Bharat Round 2</div>
          </div>
        </div>
        <p className="mt-4 text-lg text-slate-700">
          I built Kisan Vaani end to end: the voice flow, the knowledge base, the Telugu, Hindi, Tamil and English prompts, the officer desk and this site.
          If you run an FPO, a KVK or an agri programme, or you are hiring or building in voice AI for India, I would like to hear from you.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a href={WORK_URL} className="inline-flex items-center gap-2 rounded-2xl bg-green-800 px-5 py-3 text-lg font-extrabold text-white shadow active:scale-95">✉️ Work with me</a>
          <a href={AUTHOR.linkedin} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-2xl bg-sky-700 px-5 py-3 text-lg font-extrabold text-white shadow active:scale-95">in LinkedIn</a>
          <a href={AUTHOR.x} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-5 py-3 text-lg font-extrabold text-white shadow active:scale-95">𝕏 Follow on X</a>
          <a href={AUTHOR.github} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-3 text-lg font-extrabold text-slate-900 shadow ring-2 ring-slate-300 active:scale-95">GitHub @Manipal03</a>
        </div>
        <div className="mt-3 text-sm text-slate-500">Email: <a className="underline" href={WORK_URL}>{AUTHOR.email}</a></div>
      </section>

      {/* explore */}
      <section>
        <h2 className="mb-3 text-2xl font-extrabold text-green-950">Explore</h2>
        <div className="grid gap-3 sm:grid-cols-5">
          {[["/", "🎤", "Ask by voice", "The main screen"], ["/chat", "💬", "Farm assistant", "Gemini chat that knows your soil, NDVI and weather"], ["/crops", "📚", "Crop library", "27 problems in 4 languages"], ["/weather", "🌦", "Field weather", "Rain, past and next 3 days"], ["/status", "⚙️", "System status", "Live providers and key test"]].map(([to, i, t, d]) => (
            <Link key={to} to={to} className="rounded-3xl bg-white p-5 shadow ring-1 ring-slate-200 active:bg-green-50"><div className="text-3xl">{i}</div><div className="text-lg font-extrabold">{t}</div><div className="text-sm text-slate-600">{d}</div></Link>
          ))}
        </div>
      </section>

      {/* faq */}
      <section>
        <h2 className="mb-3 text-2xl font-extrabold text-green-950">Questions</h2>
        <div className="flex flex-col gap-2">
          {FAQ.map(([q, a]) => (
            <details key={q} className="rounded-2xl bg-white p-4 shadow ring-1 ring-slate-200">
              <summary className="cursor-pointer text-lg font-bold">{q}</summary>
              <p className="mt-2 text-slate-700">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <footer className="mb-4 rounded-2xl bg-white/70 p-4 text-center text-sm text-slate-600">
        <div className="font-bold text-green-900">Kisan Vaani · built by {AUTHOR.name}, {AUTHOR.uni} · MIT licence</div>
        <div className="mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 underline">
          <a href={AUTHOR.linkedin} target="_blank" rel="noreferrer">LinkedIn</a>
          <a href={AUTHOR.x} target="_blank" rel="noreferrer">X</a>
          <a href={AUTHOR.github} target="_blank" rel="noreferrer">GitHub</a>
          <a href={WORK_URL}>Email</a>
        </div>
        <div className="mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 underline">
          <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
          <a href={REPO + "/blob/main/docs/Kisan-Vaani-Pitch-Deck.pdf"} target="_blank" rel="noreferrer">Pitch deck (PDF)</a>
          <a href={REPO + "/blob/main/docs/SETUP_KEYS.md"} target="_blank" rel="noreferrer">Setup guide</a>
        </div>
        <div className="mt-1">Demo knowledge base. Not agronomic advice. Follow the label, wear gloves.</div>
      </footer>
    </Page>
  );
}
