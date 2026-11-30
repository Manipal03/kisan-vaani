import { useEffect, useMemo, useRef, useState } from "react";
import { NetworkError, getJson, postForm, postJson } from "./api";
import { BottomNav, CROP_EMOJI, Link, ui, useLang } from "./nav";
import { Lang, ensureProviders, listen, speak, stopSpeaking } from "./voice";

// ---------------------------------------------------------------- types
interface Soil { ph?: number | string | null; nitrogen?: string | null; phosphorus?: string | null; potassium?: string | null; organic_carbon?: string | null; ec?: string | null; texture?: string | null }
interface Ndvi { value?: number | string | null; date?: string | null; series?: { date: string; value: number }[] }
interface Profile {
  farmName?: string | null; location_name?: string | null; crop?: string | null; variety?: string | null; area_acres?: number | string | null;
  sowing_date?: string | null; irrigation?: string | null; notes?: string | null; soil?: Soil; ndvi?: Ndvi;
}
interface Doc { name: string; summary: string; at: number; type?: string }
interface FarmCtx { profile: Profile; docs: Doc[] }
interface Msg { id: number; role: "user" | "ai" | "sys"; text: string; images?: string[]; followups?: string[]; used?: string[] }
interface Fw { ok: boolean; temp_c?: number; humidity?: number; wind_kmh?: number; soil_moisture?: number | null; soil_temp_c?: number | null; rain_past_mm?: number; rain_next_mm?: number; et0_next_mm?: number; is_default?: boolean; lat?: number; lon?: number }

const CTX_KEY = "kv-farm-ctx";
const LOC_KEY = "kv-loc";
const emptyCtx = (): FarmCtx => ({ profile: {}, docs: [] });

/** A made-up demo farm so anyone can try the assistant without typing their own data. */
const SAMPLE: FarmCtx = {
  profile: {
    farmName: "Sample farm (demo)", location_name: "Warangal", crop: "tomato", variety: "hybrid", area_acres: 1.5, sowing_date: "2026-10-20", irrigation: "drip",
    soil: { ph: 5.8, nitrogen: "low", phosphorus: "medium", potassium: "high", organic_carbon: "0.45 %", texture: "red soil" },
    ndvi: { value: 0.46, date: "2026-11-28", series: [{ date: "2026-11-14", value: 0.58 }, { date: "2026-11-21", value: 0.52 }, { date: "2026-11-28", value: 0.46 }] },
  },
  docs: [],
};

const COMMANDS: { cmd: string; desc: string }[] = [
  { cmd: "/upload", desc: "Add a soil report, NDVI data, photo or farm details" },
  { cmd: "/profile", desc: "Edit farm, soil and NDVI details by hand" },
  { cmd: "/ph", desc: "Quick set soil pH, for example /ph 6.2" },
  { cmd: "/ndvi", desc: "Quick set NDVI, for example /ndvi 0.58" },
  { cmd: "/sample", desc: "Load a demo farm (tomato, pH 5.8, NDVI 0.46) to try the assistant" },
  { cmd: "/weather", desc: "Show live field conditions here" },
  { cmd: "/context", desc: "Show everything I know about your farm" },
  { cmd: "/clear", desc: "Clear this chat" },
  { cmd: "/reset", desc: "Forget all uploaded farm context" },
  { cmd: "/help", desc: "List commands" },
];

// ---------------------------------------------------------------- helpers
function loadCtx(): FarmCtx {
  try { const v = JSON.parse(localStorage.getItem(CTX_KEY) || ""); return { profile: v.profile ?? {}, docs: v.docs ?? [] }; } catch { return emptyCtx(); }
}
function isObj(v: unknown): v is Record<string, any> { return !!v && typeof v === "object" && !Array.isArray(v); }

/** Merge extracted values into the farm context without overwriting known values with empty ones. */
function mergeProfile(base: Record<string, any>, inc: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { ...base };
  for (const [k, v] of Object.entries(inc || {})) {
    if (v === null || v === undefined || v === "") continue;
    if (k === "series" && Array.isArray(v)) {
      const map = new Map<string, number>();
      [...(Array.isArray(out.series) ? out.series : []), ...v].forEach((s: any) => s?.date && typeof s.value === "number" && map.set(s.date, s.value));
      out.series = [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }));
    } else if (isObj(v)) out[k] = mergeProfile(isObj(out[k]) ? out[k] : {}, v);
    else out[k] = v;
  }
  if (isObj(out.ndvi) && Array.isArray(out.ndvi.series) && out.ndvi.series.length && (out.ndvi.value == null || out.ndvi.value === "")) {
    const last = out.ndvi.series[out.ndvi.series.length - 1];
    out.ndvi = { ...out.ndvi, value: last.value, date: last.date };
  }
  return out;
}

async function compressImage(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob((b) => res(b || file), "image/jpeg", 0.75));
  } catch { return file; }
}
const blobToDataUrl = (b: Blob) => new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(b); });
const plain = (t: string) => t.replace(/\*\*/g, "").replace(/^\s*[-•]\s+/gm, "").replace(/[#*_`]/g, "");

const FIELDS = ["crop", "area_acres", "sowing_date", "irrigation", "soil.ph", "soil.nitrogen", "soil.phosphorus", "soil.potassium", "soil.organic_carbon", "ndvi.value", "location_name"];
const get = (p: Profile, path: string) => path.split(".").reduce<any>((o, k) => (o ? o[k] : undefined), p);
const completeness = (p: Profile) => Math.round((FIELDS.filter((f) => { const v = get(p, f); return v !== undefined && v !== null && v !== ""; }).length / FIELDS.length) * 100);

function Rich({ text }: { text: string }) {
  const lines = text.split("\n").filter((l) => l.trim());
  const fmt = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>));
  return <>{lines.map((l, i) => (/^\s*[-•]\s+/.test(l) ? <div key={i} className="flex gap-2 pl-1"><span>•</span><span>{fmt(l.replace(/^\s*[-•]\s+/, ""))}</span></div> : <p key={i} className={i ? "mt-1.5" : ""}>{fmt(l)}</p>))}</>;
}

// ---------------------------------------------------------------- page
export default function Chat() {
  const [lang, setLang] = useLang();
  const [ctx, setCtx] = useState<FarmCtx>(loadCtx);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [sheet, setSheet] = useState<null | "upload" | "profile">(null);
  const [pending, setPending] = useState<string[]>([]);
  const [loc, setLoc] = useState<{ lat: number; lon: number } | null>(() => { try { return JSON.parse(localStorage.getItem(LOC_KEY) || "null"); } catch { return null; } });
  const [fw, setFw] = useState<Fw | null>(null);
  const idRef = useRef(1);
  const listenerRef = useRef<{ stop: () => void } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const L = lang;

  const push = (m: Omit<Msg, "id">) => { const id = idRef.current++; setMsgs((x) => [...x, { ...m, id }]); return id; };

  useEffect(() => { try { localStorage.setItem(CTX_KEY, JSON.stringify(ctx)); } catch { /* ignore */ } }, [ctx]);
  useEffect(() => { try { loc ? localStorage.setItem(LOC_KEY, JSON.stringify(loc)) : localStorage.removeItem(LOC_KEY); } catch { /* ignore */ } }, [loc]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);
  useEffect(() => () => stopSpeaking(), []);
  useEffect(() => {
    getJson<Fw>("/api/field-weather" + (loc ? `?lat=${loc.lat}&lon=${loc.lon}` : "")).then(setFw).catch(() => setFw(null));
  }, [loc]);
  useEffect(() => {
    push({ role: "ai", text: ui("chat_welcome", L), followups: ["What should I do today?", "Is my soil pH okay for my crop?", "Should I irrigate this week?", "/upload"] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // links like /chat?sample=1&ask=Should%20I%20irrigate%20today%3F load the demo farm and ask straight away
  const [autoAsk, setAutoAsk] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("sample")) setCtx(SAMPLE);
    if (q.get("ask")) setAutoAsk(q.get("ask"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (autoAsk && !busy) { const t = autoAsk; setAutoAsk(null); window.setTimeout(() => void send(t), 400); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAsk, ctx]);

  const p = ctx.profile;
  const pct = completeness(p);
  const hints = useMemo(() => (input.startsWith("/") ? COMMANDS.filter((c) => c.cmd.startsWith(input.split(" ")[0].toLowerCase())) : []), [input]);

  // ---- speaking
  async function say(id: number, text: string) {
    stopSpeaking();
    setSpeakingId(id);
    await speak(plain(text), L);
    setSpeakingId((cur) => (cur === id ? null : cur));
  }

  // ---- commands
  async function runCommand(raw: string) {
    const [cmd, ...rest] = raw.trim().split(/\s+/);
    const arg = rest.join(" ");
    push({ role: "user", text: raw });
    switch (cmd.toLowerCase()) {
      case "/upload": push({ role: "sys", text: "Opening the upload panel. Add a soil test report, NDVI file, farm details, or a photo. I read it with Gemini and add it to my context." }); setSheet("upload"); break;
      case "/profile": setSheet("profile"); break;
      case "/ph": {
        const v = parseFloat(arg);
        if (!isFinite(v)) { push({ role: "sys", text: "Give a number, for example /ph 6.2" }); break; }
        setCtx((c) => ({ ...c, profile: mergeProfile(c.profile, { soil: { ph: v } }) as Profile }));
        push({ role: "sys", text: `Saved soil pH ${v}.` }); break;
      }
      case "/ndvi": {
        const v = parseFloat(arg);
        if (!isFinite(v) || v < -1 || v > 1) { push({ role: "sys", text: "Give a value between -1 and 1, for example /ndvi 0.58" }); break; }
        setCtx((c) => ({ ...c, profile: mergeProfile(c.profile, { ndvi: { value: v, date: new Date().toISOString().slice(0, 10) } }) as Profile }));
        push({ role: "sys", text: `Saved NDVI ${v}.` }); break;
      }
      case "/weather":
        if (!fw?.ok) { push({ role: "sys", text: "Live field data is not available right now." }); break; }
        push({ role: "sys", text: `📍 ${fw.is_default ? "Warangal (default)" : `${fw.lat?.toFixed(2)}, ${fw.lon?.toFixed(2)}`}\n- Now: ${fw.temp_c} °C, humidity ${fw.humidity}%, wind ${fw.wind_kmh} km/h\n- Soil moisture: ${fw.soil_moisture ?? "n/a"} m³/m³, soil temp ${fw.soil_temp_c ?? "n/a"} °C\n- Rain: last 3 days ${fw.rain_past_mm} mm, next 3 days ${fw.rain_next_mm} mm\n- Evapotranspiration next 3 days: ${fw.et0_next_mm} mm` });
        break;
      case "/sample":
        setCtx(SAMPLE);
        push({ role: "sys", text: "Loaded a demo farm: tomato, 1.5 acres, drip, soil pH 5.8, low nitrogen, NDVI falling from 0.58 to 0.46. Now ask anything, for example: Should I irrigate today?" });
        break;
      case "/context": {
        const lines = [
          p.crop && `Crop: ${p.crop}${p.variety ? ` (${p.variety})` : ""}`, p.area_acres && `Area: ${p.area_acres} acres`, p.sowing_date && `Sown: ${p.sowing_date}`,
          p.irrigation && `Irrigation: ${p.irrigation}`, p.location_name && `Place: ${p.location_name}`,
          p.soil?.ph != null && `Soil pH: ${p.soil.ph}`, p.soil?.nitrogen && `N: ${p.soil.nitrogen}`, p.soil?.phosphorus && `P: ${p.soil.phosphorus}`, p.soil?.potassium && `K: ${p.soil.potassium}`,
          p.soil?.organic_carbon && `Organic carbon: ${p.soil.organic_carbon}`, p.ndvi?.value != null && `NDVI: ${p.ndvi.value}${p.ndvi.date ? ` (${p.ndvi.date})` : ""}`,
          ...ctx.docs.map((d) => `Document ${d.name}: ${d.summary}`),
        ].filter(Boolean) as string[];
        push({ role: "sys", text: `Farm context ${pct}% complete.\n` + (lines.length ? lines.map((l) => "- " + l).join("\n") : "- Nothing yet. Type /upload.") + "\n- Live weather, soil moisture and location are added automatically on every question." });
        break;
      }
      case "/clear": setMsgs([]); stopSpeaking(); break;
      case "/reset":
        if (window.confirm("Forget all uploaded farm context on this phone?")) { setCtx(emptyCtx()); push({ role: "sys", text: "Farm context cleared." }); }
        break;
      case "/help":
        push({ role: "sys", text: COMMANDS.map((c) => `- ${c.cmd}: ${c.desc}`).join("\n") }); break;
      default: push({ role: "sys", text: `Unknown command ${cmd}. Type /help.` });
    }
  }

  // ---- sending
  async function send(text: string, fromVoice = false) {
    const t = text.trim();
    if (busy || (!t && !pending.length)) return;
    if (t.startsWith("/")) { setInput(""); await runCommand(t); return; }
    const images = pending;
    setPending([]); setInput("");
    push({ role: "user", text: t || "(photo)", images });
    setBusy(true);
    const history = msgs.filter((m) => m.role !== "sys").slice(-12).map((m) => ({ role: m.role === "user" ? "user" : "model", text: m.text }));
    try {
      const res = await postJson<any>("/api/chat", { messages: [...history, { role: "user", text: t || "What do you see in this photo?" }], context: ctx, lang: L, lat: loc?.lat ?? null, lon: loc?.lon ?? null, images });
      if (!res.available) {
        push({ role: "sys", text: "Chat is off: key not set. Add GEMINI_API_KEY to your .env file and restart (see docs/SETUP_KEYS.md). You can still use /upload, /ph, /ndvi and /context." });
      } else if (res.error || !res.reply) {
        push({ role: "sys", text: "The AI could not answer right now: " + (res.error || "empty answer") });
      } else {
        const id = push({ role: "ai", text: res.reply, followups: res.followups, used: res.used });
        if (fromVoice || autoSpeak) void say(id, res.reply);
      }
    } catch (e) {
      push({ role: "sys", text: e instanceof NetworkError ? "You are offline. Your question was not sent." : "Could not reach the server." });
    }
    setBusy(false);
  }

  // ---- voice in
  async function micTap() {
    if (listening) { listenerRef.current?.stop(); return; }
    await ensureProviders();
    stopSpeaking(); setSpeakingId(null); setListening(true);
    const l = listen(L, { onInterim: setInput });
    listenerRef.current = l;
    const r = await l.promise;
    setListening(false); listenerRef.current = null;
    if (r.error) { setInput(""); push({ role: "sys", text: r.error === "denied" ? "Microphone permission is blocked." : "Could not listen. Please try again." }); return; }
    if (r.silence || !r.transcript.trim()) { setInput(""); push({ role: "sys", text: r.noSound ? "No sound reached the microphone. Check permission and the selected microphone." : "I did not hear anything. Tap the mic and speak." }); return; }
    setInput("");
    await send(r.transcript, true);
  }

  async function attachPhoto(file?: File) {
    if (!file) return;
    const blob = await compressImage(file);
    const url = await blobToDataUrl(blob);
    setPending((x) => (x.length >= 3 ? x : [...x, url]));
  }

  function useMyLocation() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLoc({ lat: pos.coords.latitude, lon: pos.coords.longitude }); push({ role: "sys", text: "📍 Using your location for live weather and soil moisture." }); },
      () => push({ role: "sys", text: "Location is blocked. Using Warangal." }),
      { timeout: 8000 }
    );
  }

  const chips: string[] = [];
  if (p.crop) chips.push(`${CROP_EMOJI[String(p.crop).toLowerCase()] ?? "🌱"} ${p.crop}`);
  if (p.area_acres) chips.push(`${p.area_acres} ac`);
  if (p.soil?.ph != null && p.soil.ph !== "") chips.push(`pH ${p.soil.ph}`);
  if (p.ndvi?.value != null && p.ndvi.value !== "") chips.push(`NDVI ${p.ndvi.value}`);
  if (p.irrigation) chips.push(`💧 ${p.irrigation}`);
  if (ctx.docs.length) chips.push(`📄 ${ctx.docs.length}`);

  return (
    <div className="mx-auto flex h-[100dvh] max-w-md flex-col pb-16">
      <header className="shrink-0 bg-gradient-to-r from-green-900 to-emerald-700 px-4 py-3 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <Link to="/" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-xl shadow">🌾</Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-extrabold leading-tight">{ui("chat_title", L)} <span className="rounded bg-white/20 px-1.5 py-0.5 align-middle text-[10px] font-bold">Gemini</span></h1>
            <p className="truncate text-xs text-green-100">{ui("chat_sub", L)}</p>
          </div>
          <button onClick={() => setSheet("upload")} className="shrink-0 rounded-full bg-white/15 px-3 py-2 text-sm font-bold ring-1 ring-white/50 active:bg-white/30">＋ /upload</button>
        </div>
      </header>

      {/* context strip: what the assistant knows */}
      <div className="shrink-0 border-b border-green-100 bg-white/80 px-3 py-2">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs font-bold">
          <span className="shrink-0 rounded-full bg-green-100 px-2 py-1 text-green-900">🧠 {pct}%</span>
          {chips.map((c) => <span key={c} className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-slate-800 ring-1 ring-slate-200">{c}</span>)}
          {fw?.ok && (
            <>
              <span className="shrink-0 rounded-full bg-sky-100 px-2 py-1 text-sky-900">🌡 {fw.temp_c}°C · 💧 {fw.humidity}%</span>
              {fw.soil_moisture != null && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-1 text-amber-900">🪴 soil {fw.soil_moisture}</span>}
              <span className="shrink-0 rounded-full bg-indigo-100 px-2 py-1 text-indigo-900">🌧 {fw.rain_past_mm}/{fw.rain_next_mm} mm</span>
            </>
          )}
          <button onClick={useMyLocation} className="shrink-0 rounded-full bg-green-700 px-2 py-1 text-white">📍 {loc ? "your location" : "Warangal"}</button>
        </div>
      </div>

      {/* conversation */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {msgs.map((m) => (
          <div key={m.id} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div className={`max-w-[88%] ${m.role === "user" ? "" : "w-full"}`}>
              {m.role === "user" && (
                <div className="rounded-2xl rounded-br-sm bg-green-700 px-4 py-2.5 text-lg leading-snug text-white shadow">
                  {m.images?.map((src, i) => <img key={i} src={src} alt="" className="mb-2 h-28 w-full rounded-xl object-cover" />)}
                  {m.text}
                </div>
              )}
              {m.role === "ai" && (
                <div className="flex items-start gap-2">
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-800 text-base">🌾</div>
                  <div className="min-w-0 flex-1">
                    <div className="rounded-2xl rounded-tl-sm bg-white px-4 py-3 text-lg leading-snug shadow ring-1 ring-slate-200"><Rich text={m.text} /></div>
                    {m.used && m.used.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {m.used.map((u) => <span key={u} className="rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-900 ring-1 ring-green-200">✔ {u}</span>)}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {m.id !== 1 && <button onClick={() => (speakingId === m.id ? (stopSpeaking(), setSpeakingId(null)) : void say(m.id, m.text))} className="rounded-full bg-white px-3 py-1 text-sm font-bold text-green-900 ring-1 ring-green-300 active:bg-green-50">{speakingId === m.id ? "⏹ Stop" : "🔊 Hear"}</button>}
                      {m.followups?.map((f) => (
                        <button key={f} onClick={() => void send(f)} className="rounded-full bg-green-50 px-3 py-1 text-sm font-semibold text-green-900 ring-1 ring-green-300 active:bg-green-100">{f}</button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {m.role === "sys" && <div className="rounded-2xl bg-indigo-50 px-4 py-2.5 text-base leading-snug text-indigo-950 ring-1 ring-indigo-200"><Rich text={m.text} /></div>}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-2 text-slate-500"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-green-800">🌾</span>
            <span className="flex gap-1"><span className="h-2 w-2 animate-bounce rounded-full bg-green-700" /><span className="h-2 w-2 animate-bounce rounded-full bg-green-700 [animation-delay:0.15s]" /><span className="h-2 w-2 animate-bounce rounded-full bg-green-700 [animation-delay:0.3s]" /></span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* composer */}
      <div className="shrink-0 border-t border-green-200 bg-white/95 px-3 pb-2 pt-2">
        {hints.length > 0 && (
          <div className="mb-2 max-h-40 overflow-y-auto rounded-2xl bg-white shadow ring-1 ring-slate-200">
            {hints.map((h) => (
              <button key={h.cmd} onClick={() => (["/upload", "/profile", "/sample", "/weather", "/context", "/clear", "/reset", "/help"].includes(h.cmd) ? void send(h.cmd) : setInput(h.cmd + " "))}
                className="flex w-full items-baseline gap-2 border-b border-slate-100 px-3 py-2 text-left last:border-0 active:bg-green-50">
                <b className="text-green-800">{h.cmd}</b><span className="text-sm text-slate-600">{h.desc}</span>
              </button>
            ))}
          </div>
        )}
        {pending.length > 0 && (
          <div className="mb-2 flex gap-2">{pending.map((src, i) => (
            <div key={i} className="relative"><img src={src} alt="" className="h-14 w-14 rounded-xl object-cover" />
              <button onClick={() => setPending((x) => x.filter((_, j) => j !== i))} className="absolute -right-1 -top-1 h-5 w-5 rounded-full bg-slate-800 text-[10px] text-white">✕</button></div>
          ))}</div>
        )}
        <div className="mb-1 flex items-center justify-between">
          <label className="flex items-center gap-1 text-xs font-bold text-slate-600"><input type="checkbox" checked={autoSpeak} onChange={(e) => setAutoSpeak(e.target.checked)} /> 🔊 {ui("chat_speak", L)}</label>
          <select value={L} onChange={(e) => setLang(e.target.value as Lang)} className="rounded-lg border border-green-300 bg-white px-2 py-1 text-sm font-bold text-green-900" aria-label="Language">
            <option value="te">తెలుగు</option><option value="hi">हिंदी</option><option value="ta">தமிழ்</option><option value="en">English</option>
          </select>
        </div>
        <div className="flex items-end gap-2">
          <button aria-label="Upload" onClick={() => setSheet("upload")} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-xl ring-2 ring-slate-300 active:bg-slate-100">📎</button>
          <button aria-label="Photo" onClick={() => photoInput.current?.click()} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-xl ring-2 ring-slate-300 active:bg-slate-100">📷</button>
          <input ref={photoInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void attachPhoto(e.target.files?.[0]); e.target.value = ""; }} />
          <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={1} placeholder={listening ? ui("listening", L) : ui("chat_placeholder", L)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }}
            className="max-h-28 min-h-[48px] flex-1 resize-none rounded-2xl border-2 border-green-200 bg-white px-3 py-2.5 text-lg" />
          {input.trim() || pending.length ? (
            <button aria-label="Send" onClick={() => void send(input)} disabled={busy} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-700 text-xl text-white active:bg-green-800 disabled:opacity-50">➤</button>
          ) : (
            <button aria-label="Speak" onClick={() => void micTap()} className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl text-white ${listening ? "pulse-ring bg-red-600" : "bg-green-700 active:bg-green-800"}`}>{listening ? "⏹" : "🎤"}</button>
          )}
        </div>
      </div>

      {sheet && <FarmSheet start={sheet} ctx={ctx} setCtx={setCtx} loc={loc} onLocation={useMyLocation} onClose={() => setSheet(null)} onNote={(t) => push({ role: "sys", text: t })} />}
      <BottomNav lang={L} />
    </div>
  );
}

// ---------------------------------------------------------------- /upload sheet
const IRRIGATION = ["", "drip", "sprinkler", "canal / flood", "borewell", "rainfed"];
const TEXTURES = ["", "black cotton soil", "red soil", "sandy", "loam", "clay"];

function FarmSheet({ start, ctx, setCtx, loc, onLocation, onClose, onNote }: { start: "upload" | "profile"; ctx: FarmCtx; setCtx: (f: (c: FarmCtx) => FarmCtx) => void; loc: { lat: number; lon: number } | null; onLocation: () => void; onClose: () => void; onNote: (t: string) => void }) {
  const [tab, setTab] = useState<"upload" | "profile">(start);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ name: string; summary: string; keys: string[] } | null>(null);
  const [err, setErr] = useState("");
  const [paste, setPaste] = useState("");
  const pr = ctx.profile;
  const [form, setForm] = useState({
    farmName: pr.farmName ?? "", location_name: pr.location_name ?? "", crop: pr.crop ?? "", variety: pr.variety ?? "", area_acres: String(pr.area_acres ?? ""),
    sowing_date: pr.sowing_date ?? "", irrigation: pr.irrigation ?? "", ph: String(pr.soil?.ph ?? ""), nitrogen: pr.soil?.nitrogen ?? "", phosphorus: pr.soil?.phosphorus ?? "",
    potassium: pr.soil?.potassium ?? "", organic_carbon: pr.soil?.organic_carbon ?? "", ec: pr.soil?.ec ?? "", texture: pr.soil?.texture ?? "",
    ndvi: String(pr.ndvi?.value ?? ""), ndvi_date: pr.ndvi?.date ?? "", notes: pr.notes ?? "",
  });
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  function addExtracted(name: string, res: any) {
    const prof = res.profile ?? {};
    const keys: string[] = [];
    const walk = (o: any, pre = "") => Object.entries(o || {}).forEach(([k, v]) => { if (v && typeof v === "object" && !Array.isArray(v)) walk(v, pre + k + "."); else if (Array.isArray(v) ? v.length : v !== null && v !== "") keys.push(pre + k); });
    walk(prof);
    setCtx((c) => ({ profile: mergeProfile(c.profile, prof) as Profile, docs: [...c.docs, { name, summary: res.summary || "", at: Date.now(), type: res.doc_type }].slice(-8) }));
    setFound({ name, summary: res.summary || "", keys });
    onNote(`📄 Added "${name}" to your farm context${keys.length ? `: ${keys.slice(0, 6).join(", ")}` : ""}.`);
  }

  async function handleFile(file?: File) {
    if (!file) return;
    setErr(""); setFound(null);
    if (file.size > 4 * 1024 * 1024) { setErr("File is larger than 4 MB. Please send a smaller photo or file."); return; }
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", file.type.startsWith("image/") ? await compressImage(file) : file, file.name);
      const res = await postForm<any>("/api/context/extract", body);
      if (!res.available) setErr("key not set: add GEMINI_API_KEY to enable reading uploads. You can still fill the form by hand.");
      else if (!res.ok) setErr("I could not read anything useful from that file.");
      else addExtracted(file.name, res);
    } catch (e) { setErr(e instanceof NetworkError ? "You are offline." : "Upload failed."); }
    setBusy(false);
  }

  async function handlePaste() {
    if (!paste.trim()) return;
    setErr(""); setFound(null); setBusy(true);
    try {
      const body = new FormData(); body.append("text", paste);
      const res = await postForm<any>("/api/context/extract", body);
      if (!res.available) setErr("key not set: add GEMINI_API_KEY to enable reading text.");
      else if (!res.ok) setErr("I could not find farm data in that text.");
      else { addExtracted("pasted text", res); setPaste(""); }
    } catch { setErr("Could not reach the server."); }
    setBusy(false);
  }

  function saveForm() {
    const num = (s: string) => (s.trim() === "" || isNaN(Number(s)) ? null : Number(s));
    const inc = {
      farmName: form.farmName, location_name: form.location_name, crop: form.crop.trim().toLowerCase(), variety: form.variety, area_acres: num(form.area_acres), sowing_date: form.sowing_date,
      irrigation: form.irrigation, notes: form.notes,
      soil: { ph: num(form.ph), nitrogen: form.nitrogen, phosphorus: form.phosphorus, potassium: form.potassium, organic_carbon: form.organic_carbon, ec: form.ec, texture: form.texture },
      ndvi: { value: num(form.ndvi), date: form.ndvi_date },
    };
    setCtx((c) => ({ ...c, profile: mergeProfile(c.profile, inc) as Profile }));
    onNote("✅ Farm details saved. I will use them in every answer.");
    onClose();
  }

  const input = "w-full rounded-xl border-2 border-slate-300 bg-white px-3 py-2 text-base";
  const lab = "mb-0.5 block text-xs font-extrabold uppercase tracking-wide text-slate-500";
  const cropList = Object.keys(CROP_EMOJI).filter((c) => c !== "any");

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={onClose}>
      <div className="max-h-[92%] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[#f4faf3] p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xl font-extrabold">🧠 Farm context · {completeness(ctx.profile)}%</h2>
          <button onClick={onClose} className="h-11 w-11 rounded-full bg-white text-xl shadow ring-1 ring-slate-300">✕</button>
        </div>
        <div className="mb-3 grid grid-cols-2 gap-1 rounded-2xl bg-white p-1 shadow ring-1 ring-green-200">
          {(["upload", "profile"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`rounded-xl py-2 font-extrabold ${tab === t ? "bg-green-800 text-white" : "text-green-900"}`}>{t === "upload" ? "📎 Upload" : "✍️ Farm details"}</button>
          ))}
        </div>
        <div className="mb-3 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-green-600" style={{ width: `${completeness(ctx.profile)}%` }} /></div>

        {tab === "upload" && (
          <div className="flex flex-col gap-3">
            <label className="flex cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-green-500 bg-white p-5 text-center active:bg-green-50">
              <span className="text-4xl">{busy ? "⏳" : "📄"}</span>
              <span className="text-lg font-extrabold">{busy ? "Reading with Gemini…" : "Upload a soil report, NDVI file or photo"}</span>
              <span className="text-sm text-slate-600">Photo, PDF, CSV, JSON or TXT up to 4 MB</span>
              <input type="file" className="hidden" accept="image/*,.pdf,.txt,.csv,.json,application/pdf" onChange={(e) => { void handleFile(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            <div>
              <label className={lab}>Or paste numbers or report text</label>
              <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={3} placeholder="pH 6.4, N low, P medium, K high. NDVI 21 Nov 0.55, 28 Nov 0.48" className={input} />
              <button onClick={() => void handlePaste()} disabled={busy || !paste.trim()} className="mt-1 w-full rounded-xl bg-green-700 py-2.5 font-extrabold text-white disabled:opacity-40">Read it</button>
            </div>
            <button onClick={() => { setCtx(() => SAMPLE); onNote("Loaded a demo farm. Now ask anything about it."); onClose(); }} className="rounded-xl bg-amber-100 py-2.5 font-bold text-amber-950 ring-2 ring-amber-500">🧪 Try a sample farm (demo data)</button>
            <button onClick={onLocation} className="rounded-xl bg-white py-2.5 font-bold text-green-900 ring-2 ring-green-600">📍 {loc ? "Location saved (tap to refresh)" : "Use my location for live weather and soil moisture"}</button>
            {err && <div className="rounded-xl bg-amber-100 p-3 text-sm font-semibold text-amber-900">{err}</div>}
            {found && (
              <div className="rounded-2xl bg-green-50 p-3 ring-1 ring-green-300">
                <div className="font-extrabold text-green-900">✅ Added: {found.name}</div>
                <div className="text-sm text-slate-700">{found.summary}</div>
                <div className="mt-1 flex flex-wrap gap-1">{found.keys.map((k) => <span key={k} className="rounded-full bg-white px-2 py-0.5 text-xs font-bold ring-1 ring-green-300">{k}</span>)}</div>
              </div>
            )}
            {ctx.docs.length > 0 && (
              <div><div className={lab}>Already uploaded</div>
                {ctx.docs.map((d) => <div key={d.at} className="mb-1 rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-slate-200"><b>{d.name}</b><div className="text-slate-600">{d.summary}</div></div>)}</div>
            )}
            <p className="text-xs text-slate-500">🔒 Your details are stored on this phone and sent to Gemini only to answer your questions. Do not upload ID numbers or bank details. Gemini's free tier may use prompts to improve Google products.</p>
          </div>
        )}

        {tab === "profile" && (
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><label className={lab}>Farm name</label><input className={input} value={form.farmName} onChange={(e) => set("farmName", e.target.value)} /></div>
            <div className="col-span-2"><label className={lab}>Village / place</label><input className={input} value={form.location_name} onChange={(e) => set("location_name", e.target.value)} /></div>
            <div><label className={lab}>Crop</label><input className={input} list="crops" value={form.crop} onChange={(e) => set("crop", e.target.value)} /><datalist id="crops">{cropList.map((c) => <option key={c} value={c} />)}</datalist></div>
            <div><label className={lab}>Variety</label><input className={input} value={form.variety} onChange={(e) => set("variety", e.target.value)} /></div>
            <div><label className={lab}>Area (acres)</label><input className={input} inputMode="decimal" value={form.area_acres} onChange={(e) => set("area_acres", e.target.value)} /></div>
            <div><label className={lab}>Sowing date</label><input className={input} type="date" value={form.sowing_date} onChange={(e) => set("sowing_date", e.target.value)} /></div>
            <div className="col-span-2"><label className={lab}>Irrigation</label><select className={input} value={form.irrigation} onChange={(e) => set("irrigation", e.target.value)}>{IRRIGATION.map((o) => <option key={o} value={o}>{o || "—"}</option>)}</select></div>
            <div className="col-span-2 mt-1 text-sm font-extrabold text-green-900">Soil</div>
            <div><label className={lab}>pH</label><input className={input} inputMode="decimal" value={form.ph} onChange={(e) => set("ph", e.target.value)} /></div>
            <div><label className={lab}>Texture</label><select className={input} value={form.texture} onChange={(e) => set("texture", e.target.value)}>{TEXTURES.map((o) => <option key={o} value={o}>{o || "—"}</option>)}</select></div>
            <div><label className={lab}>Nitrogen (N)</label><input className={input} placeholder="low / 180 kg/ha" value={form.nitrogen} onChange={(e) => set("nitrogen", e.target.value)} /></div>
            <div><label className={lab}>Phosphorus (P)</label><input className={input} value={form.phosphorus} onChange={(e) => set("phosphorus", e.target.value)} /></div>
            <div><label className={lab}>Potassium (K)</label><input className={input} value={form.potassium} onChange={(e) => set("potassium", e.target.value)} /></div>
            <div><label className={lab}>Organic carbon</label><input className={input} placeholder="0.5 %" value={form.organic_carbon} onChange={(e) => set("organic_carbon", e.target.value)} /></div>
            <div className="col-span-2"><label className={lab}>EC</label><input className={input} placeholder="0.8 dS/m" value={form.ec} onChange={(e) => set("ec", e.target.value)} /></div>
            <div className="col-span-2 mt-1 text-sm font-extrabold text-green-900">NDVI (from Sentinel, a drone or a satellite app)</div>
            <div><label className={lab}>NDVI value</label><input className={input} inputMode="decimal" placeholder="0.58" value={form.ndvi} onChange={(e) => set("ndvi", e.target.value)} /></div>
            <div><label className={lab}>Date</label><input className={input} type="date" value={form.ndvi_date} onChange={(e) => set("ndvi_date", e.target.value)} /></div>
            <div className="col-span-2"><label className={lab}>Notes</label><textarea className={input} rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} /></div>
            <button onClick={saveForm} className="col-span-2 rounded-2xl bg-green-800 py-3 text-lg font-extrabold text-white active:bg-green-900">Save to my farm</button>
          </div>
        )}
      </div>
    </div>
  );
}
