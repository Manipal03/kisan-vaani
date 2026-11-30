import { useEffect, useState } from "react";
import { getJson } from "./api";
import { LangSwitch, Page, ui, useLang } from "./nav";

interface Day { date: string; mm: number; prob: number | null; kind: "past" | "today" | "next" }
interface Wx { ok: boolean; past_mm: number | null; next_mm: number | null; days?: Day[]; lat: number; lon: number; is_default: boolean }

const WET_MM = 5; // same threshold the voice flow uses

export default function Weather() {
  const [lang, setLang] = useLang();
  const [wx, setWx] = useState<Wx | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [error, setError] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    setError(false);
    const qs = coords ? `?lat=${coords.lat}&lon=${coords.lon}` : "";
    getJson<Wx>("/api/weather" + qs).then(setWx).catch(() => setError(true));
  }, [coords]);

  function useMyLocation() {
    if (!navigator.geolocation) return;
    setAsking(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setCoords({ lat: p.coords.latitude, lon: p.coords.longitude }); setAsking(false); },
      () => setAsking(false),
      { timeout: 8000 }
    );
  }

  const days = wx?.days ?? [];
  const max = Math.max(10, ...days.map((d) => d.mm));
  const wet = !!wx?.ok && ((wx.past_mm ?? 0) >= WET_MM || (wx.next_mm ?? 0) >= WET_MM);
  const label = (d: Day) => new Date(d.date + "T00:00:00").toLocaleDateString(lang === "en" ? "en-IN" : `${lang}-IN`, { weekday: "short", day: "numeric" });
  const tone = { past: "bg-sky-500", today: "bg-green-600", next: "bg-indigo-500" } as const;

  return (
    <Page title={ui("wx_title", lang)} subtitle={ui("wx_sub", lang)} lang={lang}>
      <LangSwitch lang={lang} onChange={setLang} />
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-white p-3 shadow ring-1 ring-slate-200">
        <div className="min-w-0 text-sm font-semibold text-slate-700">
          📍 {wx ? (wx.is_default ? ui("wx_default", lang) : `${wx.lat.toFixed(2)}, ${wx.lon.toFixed(2)}`) : "…"}
        </div>
        <button onClick={useMyLocation} disabled={asking} className="shrink-0 rounded-full bg-green-700 px-4 py-2 text-sm font-extrabold text-white active:bg-green-800 disabled:opacity-50">
          {asking ? "…" : ui("wx_use_loc", lang)}
        </button>
      </div>

      {error && <div className="rounded-xl bg-red-100 p-3 text-red-900">Cannot reach the server.</div>}
      {wx && !wx.ok && <div className="rounded-xl bg-amber-100 p-3 text-center font-semibold text-amber-900">{ui("wx_na", lang)}</div>}

      {wx?.ok && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-3xl bg-sky-100 p-4 text-center ring-2 ring-sky-300"><div className="text-4xl font-extrabold text-sky-900">{wx.past_mm} <span className="text-lg">{ui("wx_mm", lang)}</span></div><div className="font-bold text-sky-800">{ui("wx_past", lang)}</div></div>
            <div className="rounded-3xl bg-indigo-100 p-4 text-center ring-2 ring-indigo-300"><div className="text-4xl font-extrabold text-indigo-900">{wx.next_mm} <span className="text-lg">{ui("wx_mm", lang)}</span></div><div className="font-bold text-indigo-800">{ui("wx_next", lang)}</div></div>
          </div>

          <div className="rounded-3xl bg-white p-4 shadow ring-1 ring-slate-200">
            <div className="flex h-44 items-end justify-between gap-1.5">
              {days.map((d) => (
                <div key={d.date} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <div className="text-xs font-bold text-slate-700">{d.mm}</div>
                  <div className={`w-full rounded-t-lg ${tone[d.kind]}`} style={{ height: `${Math.max(4, (d.mm / max) * 100)}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between gap-1.5 border-t border-slate-200 pt-1">
              {days.map((d) => (
                <div key={d.date} className="flex-1 text-center">
                  <div className={`text-[11px] font-extrabold ${d.kind === "today" ? "text-green-700" : "text-slate-600"}`}>{d.kind === "today" ? ui("wx_today", lang) : label(d)}</div>
                  <div className="text-[10px] text-slate-400">{d.prob != null && d.kind !== "past" ? `${d.prob}%` : ""}</div>
                </div>
              ))}
            </div>
          </div>

          <div className={`rounded-3xl p-4 text-xl font-semibold leading-snug ring-2 ${wet ? "bg-sky-50 ring-sky-300" : "bg-amber-50 ring-amber-300"}`}>
            {wet ? "🌧 " : "☀️ "}{ui(wet ? "wx_wet" : "wx_dry", lang)}
          </div>
          <p className="px-2 text-center text-xs text-slate-500">Open-Meteo · rain in mm per day · the voice advice adds this rain context automatically.</p>
        </>
      )}
    </Page>
  );
}
