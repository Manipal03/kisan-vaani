import { useEffect, useState } from "react";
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
  status: "open" | "replied";
  reply_text: string | null;
  reply_lang: string | null;
}

const LANG_NAMES: Record<string, string> = { te: "తెలుగు Telugu", hi: "हिंदी Hindi", ta: "தமிழ் Tamil", en: "English" };
const REASONS: Record<string, string> = {
  farmer_request: "Farmer asked for an officer",
  noisy_audio: "Could not hear (noise)",
  noisy_audio_photo_only: "Noise: photo only",
  dose_question: "Asked for pesticide dose",
  widespread: "Most of field affected",
  low_match: "Not sure (low match)",
  crop_unknown: "Crop unknown",
  not_sure: "Not sure",
  unsupported_crop: "Unsupported crop",
  unsupported_language: "Unsupported language",
};

export default function Officer() {
  const [items, setItems] = useState<Escalation[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getJson<Health>("/api/health").then(setHealth).catch(() => {});
    const load = () =>
      getJson<Escalation[]>("/api/escalations").then((d) => { setItems(d); setError(""); }).catch(() => setError("Cannot reach the server."));
    load();
    const t = window.setInterval(load, 4000);
    return () => clearInterval(t);
  }, []);

  const open = items.filter((i) => i.status === "open").length;

  return (
    <div className="mx-auto max-w-4xl px-4 py-4">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold text-green-900">Extension officer dashboard</h1>
          <p className="text-sm text-slate-600">Prototype: no login. {open} open · {items.length} total · refreshes every 4 s</p>
        </div>
        <a href="/" className="rounded-xl border-2 border-green-900 px-3 py-2 font-bold text-green-900">← Farmer screen</a>
      </header>
      {error && <div className="mb-3 rounded-lg bg-red-100 p-2 text-red-900">{error}</div>}
      {items.length === 0 && !error && (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center text-slate-500">
          No escalations yet. On the farmer screen run the "Noisy field" demo, or tap "Talk to an officer".
        </div>
      )}
      <div className="flex flex-col gap-4">
        {items.map((e) => (
          <Card key={e.id} e={e} llm={health?.llm ?? "none"} />
        ))}
      </div>
    </div>
  );
}

function Card({ e, llm }: { e: Escalation; llm: string }) {
  const [text, setText] = useState("");
  const [replyLang, setReplyLang] = useState(e.lang);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState("");

  async function send() {
    if (!text.trim()) return;
    setSending(true);
    try {
      const r = await postJson<{ translated: boolean }>(`/api/escalations/${e.id}/reply`, { text, reply_lang: replyLang });
      setMsg(r.translated ? "Sent. Translated to the farmer's language." : "Sent as typed.");
      setText("");
    } catch {
      setMsg("Could not send. Try again.");
    }
    setSending(false);
  }

  const local = new Date(e.created_at).toLocaleString();
  return (
    <div className={`rounded-2xl border-2 bg-white p-4 shadow-sm ${e.status === "open" ? "border-amber-500" : "border-green-600"}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold">#{e.id}</span>
        <span className={`rounded-full px-2 py-0.5 font-bold ${e.status === "open" ? "bg-amber-200 text-amber-900" : "bg-green-200 text-green-900"}`}>
          {e.status === "open" ? "OPEN" : "REPLIED"}
        </span>
        <span>🕒 {local}</span>
        <span>🗣 {LANG_NAMES[e.lang] ?? e.lang}</span>
        <span>🌱 {e.crop || "crop unknown"}</span>
        <span>📍 {e.lat != null ? `${e.lat.toFixed(2)}, ${e.lon?.toFixed(2)}` : "Warangal (default)"}</span>
      </div>
      <div className="mt-1 text-sm font-semibold text-amber-800">Why: {REASONS[e.reason] ?? e.reason}</div>
      <div className="mt-3 flex gap-3">
        {e.has_photo && (
          <a href={`/api/escalations/${e.id}/photo`} target="_blank" rel="noreferrer">
            <img src={`/api/escalations/${e.id}/photo`} alt="crop" className="h-24 w-24 rounded-xl border object-cover" />
          </a>
        )}
        <div className="flex-1">
          <div className="text-xs font-bold uppercase text-slate-500">Farmer said</div>
          <div className="text-lg">{e.transcript || <i className="text-slate-400">(nothing understood, see photo)</i>}</div>
          {e.photo_note && <div className="mt-1 text-sm text-slate-600">📷 AI note: {e.photo_note}</div>}
        </div>
      </div>

      {e.status === "replied" && (
        <div className="mt-3 rounded-xl bg-green-50 p-2 text-sm"><b>Your reply ({e.reply_lang}):</b> {e.reply_text}</div>
      )}

      <div className="mt-3">
        <label className="mb-1 flex items-center justify-between text-sm font-bold">
          <span>Reply to the farmer</span>
          <span className="rounded bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-900">🎙 Voice-typed with Wispr Flow</span>
        </label>
        <textarea value={text} onChange={(ev) => setText(ev.target.value)} rows={3} placeholder="Type, or dictate with Wispr Flow (OS-level voice typing) into this box…"
          className="w-full rounded-xl border-2 border-slate-300 p-2 text-lg" />
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <select value={replyLang} onChange={(ev) => setReplyLang(ev.target.value)} className="rounded-lg border-2 border-slate-300 px-2 py-2">
            {Object.entries(LANG_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button onClick={send} disabled={sending || !text.trim()} className="rounded-xl bg-green-800 px-5 py-2 text-lg font-extrabold text-white disabled:opacity-40">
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
