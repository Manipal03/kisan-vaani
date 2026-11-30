import { useEffect, useState } from "react";
import { Health, getJson } from "./api";
import { CROP_EMOJI, Link, Page, REPO, useLang } from "./nav";

interface Check { configured: boolean; ok: boolean | null; model: string; detail: string; ms?: number }

export default function Status() {
  const [lang] = useLang();
  const [health, setHealth] = useState<Health | null | undefined>(undefined); // undefined = still loading
  const [kb, setKb] = useState<{ entries: { crop: string; generic: boolean }[] } | null>(null);
  const [cases, setCases] = useState<{ status: string }[]>([]);
  const [checks, setChecks] = useState<Record<string, any> | "loading" | "error" | null>(null);

  useEffect(() => {
    getJson<Health>("/api/health").then(setHealth).catch(() => setHealth(null));
    getJson<any>("/api/kb").then(setKb).catch(() => {});
    getJson<{ status: string }[]>("/api/escalations").then(setCases).catch(() => {});
  }, []);

  async function runChecks() {
    setChecks("loading");
    try { setChecks(await getJson<Record<string, any>>("/api/providers/check")); } catch { setChecks("error"); }
  }

  const perCrop: Record<string, number> = {};
  kb?.entries.forEach((e) => { perCrop[e.crop] = (perCrop[e.crop] ?? 0) + 1; });
  const specific = kb?.entries.filter((e) => !e.generic).length ?? 0;
  const generic = (kb?.entries.length ?? 0) - specific;

  const row = (label: string, value: string, on: boolean) => (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
      <span className="font-bold text-slate-700">{label}</span>
      <span className={`rounded-full px-3 py-0.5 text-sm font-bold ${on ? "bg-green-100 text-green-900" : "bg-slate-200 text-slate-700"}`}>{on ? "● " : "○ "}{value}</span>
    </div>
  );

  return (
    <Page title="System status" subtitle="What is running behind the voice" lang={lang}>
      <section className="rounded-3xl bg-white p-4 shadow ring-1 ring-slate-200">
        <h2 className="mb-2 text-lg font-extrabold">Providers</h2>
        {health ? (
          <div className="flex flex-col gap-2">
            {row("Speech to text", health.models?.stt ?? health.stt, health.stt === "sarvam")}
            {row("Text to speech", health.models?.tts ?? health.tts, health.tts === "sarvam")}
            {row("Understanding", health.llm !== "none" ? `rules + ${health.models?.llm}` : "rules engine (no key)", health.llm !== "none")}
            {row("Weather", "Open-Meteo, no key", true)}
          </div>
        ) : <div className="text-slate-500">{health === undefined ? "Loading…" : "API not reachable."}</div>}
        <p className="mt-2 text-xs text-slate-500">Every provider has a fallback: no key means free browser voices and the rules engine. Nothing here ever blocks the app.</p>
        <button onClick={() => void runChecks()} className="mt-3 w-full rounded-2xl bg-indigo-700 py-3 text-lg font-extrabold text-white active:bg-indigo-800">🔑 Run live key test</button>
        {checks === "loading" && <div className="mt-2 text-center text-slate-500">Testing each configured key…</div>}
        {checks === "error" && <div className="mt-2 text-center text-red-700">Could not reach the API.</div>}
        {checks && typeof checks === "object" && (
          <ul className="mt-3 space-y-1.5">
            {Object.entries(checks).filter(([k]) => k !== "active").map(([k, v]) => {
              const c = v as Check;
              return (
                <li key={k} className="rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200">
                  {c.ok === true ? "✅" : c.ok === false ? "❌" : "⚪"} <b>{k.replace("_", " ")}</b> · {c.model}
                  <div className="text-xs text-slate-600">{c.detail}{c.ms ? ` (${c.ms} ms)` : ""}</div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-3xl bg-white p-4 shadow ring-1 ring-slate-200">
        <h2 className="mb-2 text-lg font-extrabold">Knowledge base (demo data)</h2>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-green-50 p-3 ring-1 ring-green-200"><div className="text-3xl font-extrabold text-green-900">{kb?.entries.length ?? "–"}</div><div className="text-xs font-bold text-green-800">entries</div></div>
          <div className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200"><div className="text-3xl font-extrabold text-amber-900">{specific}</div><div className="text-xs font-bold text-amber-800">crop-specific</div></div>
          <div className="rounded-2xl bg-indigo-50 p-3 ring-1 ring-indigo-200"><div className="text-3xl font-extrabold text-indigo-900">{generic}</div><div className="text-xs font-bold text-indigo-800">any-crop</div></div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {Object.entries(perCrop).filter(([c]) => c !== "any").map(([c, n]) => (
            <span key={c} className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold ring-1 ring-slate-200">{CROP_EMOJI[c] ?? "🌱"} {c} · {n}</span>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">4 languages: Telugu, Hindi, Tamil, English. 11 more crops get labelled general advice. No pesticide names or doses anywhere.</p>
      </section>

      <section className="rounded-3xl bg-white p-4 shadow ring-1 ring-slate-200">
        <h2 className="mb-2 text-lg font-extrabold">Escalations</h2>
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200"><div className="text-3xl font-extrabold text-amber-900">{cases.filter((c) => c.status === "open").length}</div><div className="text-xs font-bold text-amber-800">open</div></div>
          <div className="rounded-2xl bg-green-50 p-3 ring-1 ring-green-200"><div className="text-3xl font-extrabold text-green-900">{cases.filter((c) => c.status === "replied").length}</div><div className="text-xs font-bold text-green-800">replied</div></div>
        </div>
        <Link to="/officer" className="mt-3 block rounded-2xl bg-indigo-50 py-3 text-center font-extrabold text-indigo-900 ring-1 ring-indigo-300">👨‍🌾 Open the officer desk</Link>
      </section>

      <section className="rounded-3xl bg-white p-4 text-sm shadow ring-1 ring-slate-200">
        <h2 className="mb-2 text-lg font-extrabold">How it fits together</h2>
        <ol className="list-decimal space-y-1 pl-5 text-slate-700">
          <li>Voice in: browser Web Speech API, or Sarvam Saaras when a key is set.</li>
          <li>Rules engine: synonym map for Telugu, Hindi, Tamil, English and romanised words extracts crop, symptom, part, onset, rain, spread.</li>
          <li>Optional LLM (Gemini, Groq or Claude) adds fields, only from our vocabulary. It never writes advice.</li>
          <li>Knowledge-base score (0.3 crop, 0.5 symptoms, 0.2 part) must reach 0.6, else a human officer takes over.</li>
          <li>Open-Meteo adds rain context. Voice out: browser voice or Sarvam Bulbul.</li>
        </ol>
        <div className="mt-3 flex flex-wrap gap-2 text-sm font-bold">
          <a className="underline" href="/api/health" target="_blank" rel="noreferrer">/api/health</a>
          <a className="underline" href="/api/providers/check" target="_blank" rel="noreferrer">/api/providers/check</a>
          <a className="underline" href={REPO} target="_blank" rel="noreferrer">GitHub</a>
        </div>
      </section>
    </Page>
  );
}
