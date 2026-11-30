import { useEffect, useMemo, useState } from "react";
import { getJson } from "./api";
import { CROP_EMOJI, LangSwitch, Page, ui, useLang } from "./nav";
import { Lang, speak, stopSpeaking } from "./voice";

interface Entry {
  id: string; crop: string; generic: boolean; source: string; plant_part: string[]; weather_note: string;
  reply: Record<string, { problem: string; today: string; avoid: string }>;
  symptoms: Record<string, string[]>;
}
interface Kb { entries: Entry[]; crops: Record<string, Record<string, string>>; note: string }

export default function Crops() {
  const [lang, setLang] = useLang();
  const [kb, setKb] = useState<Kb | null>(null);
  const [error, setError] = useState(false);
  const [crop, setCrop] = useState("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  useEffect(() => { getJson<Kb>("/api/kb").then(setKb).catch(() => setError(true)); return () => stopSpeaking(); }, []);

  const cropLabel = (c: string) => (c === "any" ? ui("general_advice", lang) : kb?.crops[c]?.[lang] ?? c);
  const cropsPresent = useMemo(() => {
    const seen: string[] = [];
    kb?.entries.forEach((e) => { if (!seen.includes(e.crop)) seen.push(e.crop); });
    return seen;
  }, [kb]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (kb?.entries ?? []).filter((e) => {
      if (crop !== "all" && e.crop !== crop) return false;
      if (!needle) return true;
      const hay = [cropLabel(e.crop), e.crop, e.reply[lang]?.problem, e.reply.en.problem, ...(e.symptoms[lang] ?? []), ...(e.symptoms.en ?? [])].join(" ").toLowerCase();
      return hay.includes(needle);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kb, crop, q, lang]);

  async function hear(e: Entry) {
    stopSpeaking();
    if (speakingId === e.id) { setSpeakingId(null); return; }
    setSpeakingId(e.id);
    const r = e.reply[lang] ?? e.reply.en;
    await speak([r.problem, r.today, r.avoid].join(" "), lang as Lang);
    setSpeakingId(null);
  }

  return (
    <Page title={ui("crops_title", lang)} subtitle={ui("crops_sub", lang)} lang={lang}>
      <LangSwitch lang={lang} onChange={setLang} />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={"🔎 " + ui("crops_search", lang)}
        className="w-full rounded-2xl border-2 border-green-200 bg-white px-4 py-3 text-lg shadow-sm" />
      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1">
        {["all", ...cropsPresent].map((c) => (
          <button key={c} onClick={() => setCrop(c)}
            className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-2 text-base font-bold ring-1 ${crop === c ? "bg-green-800 text-white ring-green-900" : "bg-white text-green-900 ring-green-300"}`}>
            <span className="text-xl">{c === "all" ? "🌍" : CROP_EMOJI[c] ?? "🌱"}</span>{c === "all" ? ui("crops_all", lang) : cropLabel(c)}
          </button>
        ))}
      </div>

      {error && <div className="rounded-xl bg-red-100 p-3 text-red-900">Cannot reach the server.</div>}
      {!kb && !error && <div className="text-center text-slate-500">…</div>}
      {kb && shown.length === 0 && <div className="rounded-2xl bg-white p-6 text-center text-slate-500">—</div>}

      {shown.map((e) => {
        const r = e.reply[lang] ?? e.reply.en;
        const isOpen = open === e.id;
        return (
          <div key={e.id} className="overflow-hidden rounded-3xl bg-white shadow ring-1 ring-slate-200">
            <button className="flex w-full items-start gap-3 p-3 text-left" onClick={() => setOpen(isOpen ? null : e.id)}>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-100 text-3xl">{CROP_EMOJI[e.crop] ?? "🌱"}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  {cropLabel(e.crop)}{e.generic && <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] text-indigo-900">🌐</span>}
                </span>
                <span className="block text-lg font-bold leading-snug">{r.problem}</span>
                <span className="mt-1 flex flex-wrap gap-1">
                  {(e.symptoms[lang] ?? []).slice(0, 4).map((s) => <span key={s} className="rounded-full bg-green-50 px-2 py-0.5 text-sm font-semibold text-green-900 ring-1 ring-green-200">{s}</span>)}
                </span>
              </span>
              <span className="pt-1 text-slate-400">{isOpen ? "▲" : "▼"}</span>
            </button>
            {isOpen && (
              <div className="flex flex-col gap-2 border-t border-slate-100 bg-slate-50 p-3">
                <div className="rounded-2xl bg-green-50 p-3 ring-1 ring-green-300"><div className="text-xs font-extrabold uppercase text-slate-600">✅ {ui("today", lang)}</div><div className="text-lg font-semibold leading-snug">{r.today}</div></div>
                <div className="rounded-2xl bg-red-50 p-3 ring-1 ring-red-300"><div className="text-xs font-extrabold uppercase text-slate-600">⛔ {ui("avoid", lang)}</div><div className="text-lg font-semibold leading-snug">{r.avoid}</div></div>
                <button onClick={() => void hear(e)} className="min-h-[52px] rounded-2xl bg-green-700 text-lg font-extrabold text-white active:bg-green-800">
                  {speakingId === e.id ? "⏹" : "🔊"} {ui("hear", lang)}
                </button>
                <div className="text-[11px] text-slate-400">{e.source} · 🧤 {ui("safety_footer", lang)}</div>
              </div>
            )}
          </div>
        );
      })}
      {kb && <p className="px-2 pb-2 text-center text-xs text-slate-500">{kb.note}</p>}
    </Page>
  );
}
