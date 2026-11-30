import { useEffect, useMemo, useState } from "react";
import { Health, getJson, postJson } from "./api";

interface Escalation {
  id: number;
  created_at: string;
  lang: string;
  transcript: string;
  crop: string;
  lat: number | null;
  lon: number | null;
  reason: string;
  has_photo: boolean;
  photo_note: string | null;
  summary: string | null;
  status: "open" | "replied";
  reply_text: string | null;
  reply_lang: string | null;
  replied_at: string | null;
}

const LANG_NAMES: Record<string, string> = { te: "తెలుగు Telugu", hi: "हिंदी Hindi", ta: "தமிழ் Tamil", en: "English" };

// reason -> label and how urgent it is
const REASONS: Record<string, { label: string; urgent: boolean }> = {
  farmer_request: { label: "Farmer asked for an officer", urgent: false },
  noisy_audio: { label: "Could not hear (noise)", urgent: false },
  noisy_audio_photo_only: { label: "Noise: photo only", urgent: false },
  dose_question: { label: "Asked for a pesticide dose", urgent: true },
  widespread: { label: "Most of the field affected", urgent: true },
  low_match: { label: "Not sure (low match)", urgent: false },
  crop_unknown: { label: "Crop unknown", urgent: false },
  not_sure: { label: "Not sure", urgent: false },
  unsupported_crop: { label: "Crop not in knowledge base", urgent: false },
  unsupported_language: { label: "Unsupported language", urgent: false },
};

// one-tap reply starters, in the farmer's language; the officer edits or dictates over them
const QUICK: { label: string; text: Record<string, string> }[] = [
  { label: "Visit tomorrow", text: {
    en: "I will visit your field tomorrow morning. Please keep the affected plants as they are.",
    te: "రేపు ఉదయం మీ పొలానికి వస్తాను. ప్రభావితమైన మొక్కలను అలాగే ఉంచండి.",
    hi: "मैं कल सुबह आपके खेत आऊँगा। प्रभावित पौधों को वैसे ही रहने दें।",
    ta: "நாளை காலை உங்கள் வயலுக்கு வருகிறேன். பாதித்த செடிகளை அப்படியே வையுங்கள்." } },
  { label: "Clearer photo", text: {
    en: "Please send a clear photo of the leaf, both sides, in daylight.",
    te: "ఆకు రెండు వైపులా, పగటి వెలుతురులో స్పష్టమైన ఫొటో పంపండి.",
    hi: "कृपया दिन की रोशनी में पत्ते की दोनों तरफ़ की साफ़ फ़ोटो भेजें।",
    ta: "பகல் வெளிச்சத்தில் இலையின் இரு பக்கமும் தெளிவான படம் அனுப்புங்கள்." } },
  { label: "Do not spray yet", text: {
    en: "Please do not spray anything yet. Wait for my visit.",
    te: "ఇప్పుడే ఏ మందూ కొట్టకండి. నేను వచ్చే వరకు ఆగండి.",
    hi: "अभी कोई दवा न छिड़कें। मेरे आने तक रुकें।",
    ta: "இப்போது எந்த மருந்தும் தெளிக்காதீர்கள். நான் வரும் வரை காத்திருங்கள்." } },
  { label: "Bring a sample to KVK", text: {
    en: "Please bring a sample leaf to the nearest KVK or agriculture office.",
    te: "ఒక ఆకు నమూనాను దగ్గరలోని KVK లేదా వ్యవసాయ కార్యాలయానికి తీసుకురండి.",
    hi: "कृपया एक पत्ती का नमूना नज़दीकी KVK या कृषि कार्यालय लाएँ।",
    ta: "ஒரு இலை மாதிரியை அருகிலுள்ள KVK அல்லது வேளாண் அலுவலகத்துக்கு கொண்டு வாருங்கள்." } },
  { label: "Watch and report", text: {
    en: "Check the plants again tomorrow morning and tell me if it spreads.",
    te: "రేపు ఉదయం మొక్కలను మళ్లీ చూసి, వ్యాపిస్తే నాకు చెప్పండి.",
    hi: "कल सुबह पौधों को फिर देखें और फैले तो मुझे बताएँ।",
    ta: "நாளை காலை செடிகளை மீண்டும் பார்த்து, பரவினால் எனக்குச் சொல்லுங்கள்." } },
];

function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export default function Officer() {
  const [items, setItems] = useState<Escalation[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"open" | "replied" | "all">("open");

  useEffect(() => {
    getJson<Health>("/api/health").then(setHealth).catch(() => {});
    const load = () =>
      getJson<Escalation[]>("/api/escalations").then((d) => { setItems(d); setError(""); }).catch(() => setError("Cannot reach the server."));
    load();
    const t = window.setInterval(load, 4000);
    return () => clearInterval(t);
  }, []);

  const open = items.filter((i) => i.status === "open");
  const replied = items.filter((i) => i.status === "replied");
  const avgMin = useMemo(() => {
    const done = replied.filter((i) => i.replied_at);
    if (!done.length) return null;
    const mins = done.map((i) => (new Date(i.replied_at!).getTime() - new Date(i.created_at).getTime()) / 60000);
    return Math.max(0, Math.round(mins.reduce((a, b) => a + b, 0) / mins.length));
  }, [replied]);
  const urgent = open.filter((i) => REASONS[i.reason]?.urgent).length;

  const shown = (tab === "all" ? items : tab === "open" ? open : replied)
    .slice()
    .sort((a, b) => Number(REASONS[b.reason]?.urgent ?? 0) - Number(REASONS[a.reason]?.urgent ?? 0) || b.id - a.id);

  return (
    <div className="min-h-full">
      <header className="bg-gradient-to-r from-indigo-900 to-blue-700 px-4 py-4 text-white shadow-lg">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-2xl">👨‍🌾</div>
            <div>
              <h1 className="text-xl font-extrabold leading-none">Extension officer desk</h1>
              <p className="mt-1 text-sm text-blue-100">Cases the farmer app could not settle · prototype, no login · refreshes every 4 s</p>
            </div>
          </div>
          <a href="/" className="rounded-full bg-white/15 px-4 py-2 font-bold ring-1 ring-white/50">← Farmer screen</a>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-4">
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Open cases" value={open.length} tone="amber" />
          <Stat label="Urgent" value={urgent} tone="red" hint="dose question or whole field" />
          <Stat label="Replied" value={replied.length} tone="green" />
          <Stat label="Avg reply time" value={avgMin == null ? "–" : `${avgMin} min`} tone="blue" />
        </div>

        <div className="mb-4 flex gap-2">
          {(["open", "replied", "all"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`rounded-full px-4 py-2 font-bold capitalize ${tab === t ? "bg-indigo-800 text-white" : "bg-white text-indigo-900 ring-1 ring-indigo-200"}`}>
              {t} {t === "open" ? `(${open.length})` : t === "replied" ? `(${replied.length})` : `(${items.length})`}
            </button>
          ))}
        </div>

        {error && <div className="mb-3 rounded-lg bg-red-100 p-2 text-red-900">{error}</div>}
        {shown.length === 0 && !error && (
          <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white/60 p-8 text-center text-slate-500">
            {tab === "open" ? "No open cases. " : ""}On the farmer screen run the “Noisy field” demo, or tap 👨‍🌾 Talk to an officer, and the case shows up here.
          </div>
        )}
        <div className="flex flex-col gap-4">
          {shown.map((e) => <Card key={e.id} e={e} llm={health?.llm ?? "none"} />)}
        </div>
      </main>
    </div>
  );
}

function Stat({ label, value, tone, hint }: { label: string; value: number | string; tone: string; hint?: string }) {
  const tones: Record<string, string> = {
    amber: "bg-amber-50 text-amber-900 ring-amber-300", red: "bg-red-50 text-red-900 ring-red-300",
    green: "bg-green-50 text-green-900 ring-green-300", blue: "bg-blue-50 text-blue-900 ring-blue-300",
  };
  return (
    <div className={`rounded-2xl p-3 shadow-sm ring-2 ${tones[tone]}`}>
      <div className="text-3xl font-extrabold">{value}</div>
      <div className="text-sm font-bold">{label}</div>
      {hint && <div className="text-[11px] opacity-70">{hint}</div>}
    </div>
  );
}

function Chip({ children, tone = "slate" }: { children: React.ReactNode; tone?: string }) {
  const t: Record<string, string> = { slate: "bg-slate-100 text-slate-800 ring-slate-200", green: "bg-green-100 text-green-900 ring-green-300", indigo: "bg-indigo-100 text-indigo-900 ring-indigo-300" };
  return <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ring-1 ${t[tone]}`}>{children}</span>;
}

function Card({ e, llm }: { e: Escalation; llm: string }) {
  const [text, setText] = useState("");
  const [replyLang, setReplyLang] = useState(e.lang);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState("");

  const info = useMemo(() => {
    try { return e.summary ? JSON.parse(e.summary) : null; } catch { return null; }
  }, [e.summary]);
  const fields = info?.fields ?? {};
  const reason = REASONS[e.reason] ?? { label: e.reason, urgent: false };

  async function send() {
    if (!text.trim()) return;
    setSending(true);
    try {
      const r = await postJson<{ translated: boolean }>(`/api/escalations/${e.id}/reply`, { text, reply_lang: replyLang });
      setMsg(r.translated ? "Sent, translated to the farmer's language." : "Sent as typed.");
      setText("");
    } catch {
      setMsg("Could not send. Try again.");
    }
    setSending(false);
  }

  const map = e.lat != null ? `https://www.google.com/maps?q=${e.lat},${e.lon}` : `https://www.google.com/maps?q=17.97,79.59`;
  return (
    <div className={`overflow-hidden rounded-2xl bg-white shadow-md ring-2 ${reason.urgent && e.status === "open" ? "ring-red-400" : e.status === "open" ? "ring-amber-400" : "ring-green-500"}`}>
      <div className="flex flex-wrap items-center gap-2 bg-slate-50 px-4 py-2 text-sm">
        <span className="rounded-full bg-slate-800 px-2 py-0.5 font-bold text-white">#{e.id}</span>
        <span className={`rounded-full px-2 py-0.5 font-bold ${e.status === "open" ? "bg-amber-200 text-amber-900" : "bg-green-200 text-green-900"}`}>{e.status === "open" ? "OPEN" : "REPLIED"}</span>
        {reason.urgent && <span className="rounded-full bg-red-600 px-2 py-0.5 font-bold text-white">URGENT</span>}
        <span className="text-slate-600">🕒 {ago(e.created_at)} · {new Date(e.created_at).toLocaleString()}</span>
        <span className="ml-auto text-slate-700">🗣 {LANG_NAMES[e.lang] ?? e.lang}</span>
      </div>

      <div className="grid gap-4 p-4 md:grid-cols-[auto,1fr]">
        {e.has_photo ? (
          <a href={`/api/escalations/${e.id}/photo`} target="_blank" rel="noreferrer" className="block">
            <img src={`/api/escalations/${e.id}/photo`} alt="crop" className="h-40 w-full rounded-xl border object-cover md:w-40" />
          </a>
        ) : (
          <div className="flex h-40 w-full items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-sm text-slate-400 md:w-40">no photo</div>
        )}
        <div className="min-w-0">
          <div className="mb-1 text-sm font-bold text-amber-800">Why it came to you: {reason.label}</div>
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Farmer said</div>
          <div className="text-xl leading-snug">{e.transcript || <i className="text-slate-400">(nothing understood, see photo)</i>}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Chip>🌱 {fields.crop || e.crop || "crop unknown"}</Chip>
            {(fields.symptoms ?? []).map((s: string) => <Chip key={s} tone="green">{s.replace(/_/g, " ")}</Chip>)}
            {(fields.parts ?? []).map((s: string) => <Chip key={s} tone="indigo">{s}</Chip>)}
            {fields.onset && <Chip>⏱ {fields.onset}</Chip>}
            {fields.spread && <Chip>↔ {fields.spread === "most" ? "most of field" : "few plants"}</Chip>}
            <a href={map} target="_blank" rel="noreferrer" className="rounded-full bg-slate-100 px-2.5 py-0.5 text-sm font-semibold text-blue-800 ring-1 ring-slate-200 underline">
              📍 {e.lat != null ? `${e.lat.toFixed(2)}, ${e.lon?.toFixed(2)}` : "Warangal (default)"}
            </a>
          </div>
          {info?.notes?.length > 0 && (
            <details className="mt-2 rounded-xl bg-indigo-50 p-2 text-sm ring-1 ring-indigo-200">
              <summary className="cursor-pointer font-bold text-indigo-900">🔎 What the app understood and why it escalated</summary>
              <ul className="mt-1 list-disc pl-5 text-slate-800">{info.notes.map((n: string, i: number) => <li key={i}>{n}</li>)}</ul>
            </details>
          )}
          {e.photo_note && <div className="mt-2 text-sm text-slate-600">📷 AI note: {e.photo_note}</div>}
        </div>
      </div>

      {e.status === "replied" && (
        <div className="mx-4 mb-3 rounded-xl bg-green-50 p-2 text-sm"><b>Your reply ({e.reply_lang}):</b> {e.reply_text}</div>
      )}

      <div className="border-t border-slate-100 bg-slate-50/60 p-4">
        <label className="mb-1 flex flex-wrap items-center justify-between gap-1 text-sm font-bold">
          <span>Reply to the farmer (spoken to them in their language)</span>
          <span className="rounded bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-900">🎙 Voice-typed with Wispr Flow</span>
        </label>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {QUICK.map((q) => (
            <button key={q.label} onClick={() => setText(q.text[replyLang] ?? q.text.en)}
              className="rounded-full bg-white px-3 py-1 text-sm font-semibold text-indigo-900 ring-1 ring-indigo-300 active:bg-indigo-50">⚡ {q.label}</button>
          ))}
        </div>
        <textarea value={text} onChange={(ev) => setText(ev.target.value)} rows={3} placeholder="Type, or dictate with Wispr Flow (OS-level voice typing) into this box…"
          className="w-full rounded-xl border-2 border-slate-300 p-2 text-lg" />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select value={replyLang} onChange={(ev) => setReplyLang(ev.target.value)} className="rounded-lg border-2 border-slate-300 bg-white px-2 py-2">
            {Object.entries(LANG_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button onClick={send} disabled={sending || !text.trim()} className="rounded-xl bg-indigo-800 px-5 py-2 text-lg font-extrabold text-white disabled:opacity-40">
            {sending ? "Sending…" : "Send voice note"}
          </button>
          {msg && <span className="text-sm text-slate-700">{msg}</span>}
        </div>
        <p className="mt-1 text-xs text-slate-600">
          {llm === "none"
            ? "Translation key not set — reply in the farmer's language. Pick the reply language; the text is spoken to the farmer exactly as written."
            : `Translation is on (${llm}): write in any language and it is translated to the farmer's language.`}
        </p>
      </div>
    </div>
  );
}
