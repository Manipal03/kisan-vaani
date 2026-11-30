import { useCallback, useEffect, useRef, useState } from "react";
import prompts from "./i18n/prompts.json";
import {
  LANGS, Lang, SpeakLang, ListenResult, browserSttSupported, browserVoiceAvailable, clearMocks, hasMocks, listen,
  providers, queueMock, speak, startBargeMonitor, stopBargeMonitor, stopSpeaking,
} from "./voice";
import { Health, NetworkError, getJson, isOnline, net, postForm, postJson } from "./api";
import { QueueItem, queueAdd, queueAll, queueDelete } from "./offline";
import { Demo, MAIN_DEMOS, MORE_DEMOS } from "./demos";

const P = prompts as any;
const line = (key: string, lang: SpeakLang): string => P[key]?.[lang] ?? P[key]?.en ?? "";
const ui = (key: string, lang: SpeakLang): string => P.ui[key]?.[lang] ?? P.ui[key]?.en ?? "";

function fill(template: string, vars: Record<string, string>) {
  let t = template;
  for (const [k, v] of Object.entries(vars)) t = t.split(`{${k}}`).join(v);
  // when a variable is empty, tidy up the leftover commas ("You said , spots")
  return t.replace(/\s+,/g, ",").replace(/(^|\s)[,]\s*/g, "$1").replace(/,\s*,/g, ",").replace(/\s{2,}/g, " ").trim();
}

function hasWord(text: string, words: string[]) {
  const t = text.toLowerCase();
  return words.some((w) => (/^[a-z ]+$/.test(w) ? new RegExp(`\\b${w}\\b`).test(t) : t.includes(w)));
}
function yesNo(text: string): "yes" | "no" | null {
  if (hasWord(text, P._words.no)) return "no";
  if (hasWord(text, P._words.yes)) return "yes";
  return null;
}

interface TraceStep { step: string; detail: string }
interface Turn { id: number; demo: boolean; steps: TraceStep[] }
interface Card { problem: string; today: string; avoid: string; safety: string; source: string; entryId: string }
interface Ctx { fields: any; asked: number; noise_fails: number; text: string; confirmed: boolean }
interface VoiceNote { id: number; text: string; lang: SpeakLang }

const freshCtx = (): Ctx => ({ fields: {}, asked: 0, noise_fails: 0, text: "", confirmed: false });

function deviceId() {
  try {
    let d = localStorage.getItem("kv-device");
    if (!d) {
      d = (crypto.randomUUID?.() ?? String(Math.random()).slice(2)) as string;
      localStorage.setItem("kv-device", d);
    }
    return d;
  } catch {
    return "anon-device";
  }
}

async function compressPhoto(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob((b) => res(b || file), "image/jpeg", 0.72));
  } catch {
    return file;
  }
}

type Phase = "idle" | "listening" | "thinking" | "speaking";
type Choice = null | "yesno" | "noise_offer" | "officer_offer";
type Expect = null | "confirm" | "escalate" | "after_reply";

export default function Farmer() {
  const [lang, setLangState] = useState<Lang>(() => ((localStorage.getItem("kv-lang") as Lang) || "te"));
  const [phase, setPhase] = useState<Phase>("idle");
  const [transcript, setTranscript] = useState("");
  const [spoken, setSpoken] = useState("");
  const [card, setCard] = useState<Card | null>(null);
  const [choice, setChoice] = useState<Choice>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [noVoice, setNoVoice] = useState(false);
  const [traces, setTraces] = useState<Turn[]>([]);
  const [showTrace, setShowTrace] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [weatherChip, setWeatherChip] = useState<string>("");
  const [note, setNote] = useState("");
  const [voiceNote, setVoiceNote] = useState<VoiceNote | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [queued, setQueued] = useState(0);
  const [offlineSim, setOfflineSim] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [bargeIn, setBargeIn] = useState(() => navigator.maxTouchPoints > 0);
  const [located, setLocated] = useState(false);

  // Mutable conversation state lives in refs so async voice flows always see the latest values.
  const langRef = useRef<Lang>(lang);
  const ctx = useRef<Ctx>(freshCtx());
  const epoch = useRef(0); // bump to cancel any running voice flow (barge-in, new turn)
  const expect = useRef<Expect>(null);
  const escReason = useRef("farmer_request");
  const silences = useRef(0);
  const greeted = useRef(false);
  const justGreeted = useRef(false);
  const listener = useRef<{ stop: () => void } | null>(null);
  const lastReply = useRef<string[]>([]);
  const photo = useRef<Blob | null>(null);
  const loc = useRef<{ lat: number; lon: number } | null>(null);
  const demoMode = useRef(false);
  const autoOfficer = useRef(false);
  const bargeRef = useRef(bargeIn);
  const turnId = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const device = useRef(deviceId());

  bargeRef.current = bargeIn;

  const setLang = (l: Lang) => {
    langRef.current = l;
    setLangState(l);
    try { localStorage.setItem("kv-lang", l); } catch { /* ignore */ }
  };

  // ------------------------------------------------------------------ health + voices
  useEffect(() => {
    getJson<Health>("/api/health").then((h) => {
      setHealth(h);
      providers.stt = h.stt;
      providers.tts = h.tts;
    }).catch(() => setHealth(null));
    const check = () => setNoVoice(providers.tts === "browser" && !browserVoiceAvailable(langRef.current));
    check();
    window.speechSynthesis?.addEventListener?.("voiceschanged", check);
    return () => window.speechSynthesis?.removeEventListener?.("voiceschanged", check);
  }, []);
  useEffect(() => {
    setNoVoice(providers.tts === "browser" && !browserVoiceAvailable(lang));
  }, [lang]);

  // ------------------------------------------------------------------ speaking
  /** Speak one line. Returns false if it was cancelled (barge-in or a new turn). */
  const say = useCallback(async (text: string, rate = 1, myEpoch = epoch.current): Promise<boolean> => {
    if (!text) return true;
    setSpoken(text);
    setPhase((p) => (p === "thinking" ? p : "speaking"));
    if (bargeRef.current && providers.tts === "browser") {
      startBargeMonitor(() => {
        // the farmer started talking over us: stop playback and listen
        epoch.current++;
        stopSpeaking();
        void startTurn();
      });
    }
    const r = await speak(text, langRef.current, rate);
    stopBargeMonitor();
    if (r === "no-voice") setNoVoice(true);
    const alive = myEpoch === epoch.current && r !== "cancelled";
    if (alive) setPhase((p) => (p === "speaking" ? "idle" : p));
    return alive;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sayKey = (key: string, vars: Record<string, string> = {}, myEpoch = epoch.current) =>
    say(fill(line(key, langRef.current), vars), 1, myEpoch);

  // ------------------------------------------------------------------ first tap: greeting + location
  useEffect(() => {
    const onFirstClick = (e: Event) => {
      if (greeted.current) return;
      greeted.current = true;
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (p) => { loc.current = { lat: p.coords.latitude, lon: p.coords.longitude }; setLocated(true); },
          () => { /* denied: backend uses Warangal */ },
          { timeout: 8000 }
        );
      }
      const target = e.target as HTMLElement;
      if (target.closest("[data-nogreet]")) return;
      justGreeted.current = true;
      setTimeout(() => (justGreeted.current = false), 50);
      void sayKey("greeting");
    };
    window.addEventListener("click", onFirstClick, { capture: true });
    return () => window.removeEventListener("click", onFirstClick, { capture: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------------ one listening turn
  async function startTurn() {
    const my = ++epoch.current;
    stopSpeaking();
    stopBargeMonitor();
    setPhase("listening");
    setInterim("");
    const l = listen(langRef.current, { onInterim: setInterim });
    listener.current = l;
    const r = await l.promise;
    listener.current = null;
    if (my !== epoch.current) return;
    await handleResult(r, my);
  }
  const setInterim = (t: string) => setTranscript(t);

  async function handleResult(r: ListenResult, my: number) {
    if (r.error) {
      setPhase("idle");
      const msg: Record<string, string> = {
        unsupported: "This browser has no speech recognition. Use Chrome on Android or desktop, or try the Demo button.",
        denied: "Microphone permission is blocked. Allow the microphone, or try the Demo button.",
        network: "Speech recognition needs a network connection.",
        "no-mic": "No microphone found.",
      };
      setNote(msg[r.error] || "Could not listen. Please try again.");
      return;
    }
    setNote("");
    if (r.silence || !r.transcript.trim()) return handleSilence(my);
    silences.current = 0;
    setTranscript(r.transcript);

    const exp = expect.current;
    if (exp) {
      const yn = yesNo(r.transcript);
      if (exp === "confirm" && yn) return answerConfirm(yn === "yes", my);
      if (exp === "escalate" && yn) {
        expect.current = null;
        setChoice(null);
        return yn === "yes" ? doEscalate(escReason.current, my) : endConversation(my, true);
      }
      if (exp === "after_reply") {
        if (yn === "no") return endConversation(my);
        if (yn === "yes" || hasWord(r.transcript, P._words.repeat)) return repeatReply(1);
        ctx.current = freshCtx(); // a brand new question
        setCard(null);
      }
      expect.current = null;
      setChoice(null);
    }
    await runUnderstand(r.transcript, r.confidence, my, r.detectedLang);
  }

  async function handleSilence(my: number) {
    silences.current += 1;
    if (silences.current === 1) {
      if (await sayKey("silence_prompt", {}, my)) await startTurn();
    } else {
      silences.current = 0;
      setPhase("idle"); // stop and show the mic again
    }
  }

  async function endConversation(my: number, withClosing = false) {
    expect.current = null;
    setChoice(null);
    setPhase("idle");
    if (withClosing) await sayKey("closing", {}, my);
  }

  // ------------------------------------------------------------------ understanding
  async function callUnderstand(body: any) {
    return postJson<any>("/api/understand", body);
  }

  async function runUnderstand(transcriptText: string, confidence: number | null, my: number, sttLang?: string) {
    setPhase("thinking");
    const body = {
      transcript: transcriptText, confidence, lang: langRef.current, context: ctx.current,
      lat: loc.current?.lat ?? null, lon: loc.current?.lon ?? null, stt_lang: sttLang ?? null,
    };
    let slow: number | undefined;
    slow = window.setTimeout(() => {
      if (my === epoch.current) void sayKey("let_me_check", {}, my);
    }, 3000);
    try {
      const res = await callUnderstand(body);
      clearTimeout(slow);
      if (my !== epoch.current) return;
      stopSpeaking(); // cut "let me check" if it is still playing
      await applyResult(res, my);
    } catch (e) {
      clearTimeout(slow);
      if (e instanceof NetworkError) {
        await queueAdd({ type: "understand", transcript: transcriptText, confidence, lang: langRef.current, context: ctx.current, lat: body.lat, lon: body.lon, demo: demoMode.current });
        void refreshQueue();
        setPhase("idle");
        await sayKey("offline_saved", {}, my);
        setPhase("idle");
      } else {
        setPhase("idle");
        setNote("Server error. Please try again.");
      }
    }
  }

  async function answerConfirm(yes: boolean, my: number) {
    expect.current = null;
    setChoice(null);
    if (yes) {
      ctx.current = { ...ctx.current, confirmed: true };
      setPhase("thinking");
      try {
        const res = await callUnderstand({ transcript: "", confidence: null, lang: langRef.current, context: ctx.current, lat: loc.current?.lat ?? null, lon: loc.current?.lon ?? null });
        if (my !== epoch.current) return;
        await applyResult(res, my);
      } catch {
        setPhase("idle");
        setNote("Network problem. Please try again.");
      }
    } else {
      ctx.current = { ...freshCtx(), asked: ctx.current.asked };
      if (await sayKey("tell_again", {}, my)) await startTurn();
    }
  }

  async function applyResult(res: any, my: number) {
    const live = () => my === epoch.current;
    ctx.current = { fields: res.fields, asked: res.asked, noise_fails: res.noise_fails, text: res.text, confirmed: false };
    if (res.detected_lang && res.detected_lang !== langRef.current) setLang(res.detected_lang);
    setTraces((t) => [...t.slice(-5), { id: ++turnId.current, demo: demoMode.current, steps: res.trace }]);
    const L = langRef.current;
    const vars = { crop: res.labels?.crop ?? "", symptom: res.labels?.symptom ?? "" };

    switch (res.action) {
      case "retry":
        if (await sayKey(res.prompt, vars, my)) await startTurn();
        return;
      case "noise_offer":
        setChoice("noise_offer");
        escReason.current = "noisy_audio";
        setPhase("idle");
        await sayKey(res.prompt, vars, my);
        if (autoOfficer.current && live()) {
          autoOfficer.current = false;
          setTimeout(() => void doEscalate("noisy_audio", epoch.current), 1800);
        }
        return;
      case "ask":
      case "unclear":
        if (await sayKey(res.prompt, vars, my)) await startTurn();
        return;
      case "confirm":
        expect.current = "confirm";
        setChoice("yesno");
        if (await sayKey(res.prompt, vars, my)) await startTurn();
        return;
      case "offtopic":
        setPhase("idle");
        await sayKey(res.prompt, vars, my);
        setPhase("idle");
        return;
      case "unsupported_lang":
      case "unsupported_crop":
        setChoice("officer_offer");
        escReason.current = res.escalate_reason || "unsupported";
        setPhase("idle");
        await sayKey(res.prompt, vars, my);
        setPhase("idle");
        return;
      case "escalate":
        expect.current = "escalate";
        escReason.current = res.escalate_reason || "not_sure";
        setChoice("yesno");
        if (await sayKey(res.prompt, vars, my)) await startTurn();
        return;
      case "answer": {
        const r = res.reply;
        const rain = r.rain_key ? line(r.rain_key, L) : "";
        const problem = [r.problem, rain].filter(Boolean).join(" ");
        const safety = r.safety_key ? line(r.safety_key, L) : "";
        setCard({ problem, today: r.today, avoid: r.avoid, safety, source: r.source, entryId: r.entry_id });
        const w = res.weather;
        setWeatherChip(w?.ok ? `🌧 ${w.past_mm} mm ← → ${w.next_mm} mm` : "");
        lastReply.current = [problem, r.today, r.avoid, safety].filter(Boolean);
        expect.current = "after_reply";
        setChoice(null);
        await speakReply(1, my);
        return;
      }
    }
  }

  async function speakReply(rate: number, my: number) {
    for (const l of lastReply.current) {
      if (!(await say(l, rate, my))) return;
    }
    // After the closing line the farmer can tap the mic and say "repeat", "yes/no" or a new question.
    await say(line("closing", langRef.current), 1, my);
    setPhase("idle");
  }

  async function repeatReply(rate: number) {
    if (!lastReply.current.length) return;
    const my = ++epoch.current;
    stopSpeaking();
    await speakReply(rate, my);
  }

  // ------------------------------------------------------------------ escalation to the officer
  async function doEscalate(reason: string, my: number) {
    setChoice(null);
    expect.current = null;
    const item = {
      type: "escalation" as const, lang: langRef.current, transcript: ctx.current.text, crop: ctx.current.fields?.crop ?? "",
      lat: loc.current?.lat ?? null, lon: loc.current?.lon ?? null, reason, photo: photo.current,
    };
    try {
      const fd = new FormData();
      fd.append("device_id", device.current);
      fd.append("lang", item.lang);
      fd.append("transcript", item.transcript);
      fd.append("crop", item.crop);
      fd.append("reason", reason);
      if (item.lat != null) fd.append("lat", String(item.lat));
      if (item.lon != null) fd.append("lon", String(item.lon));
      if (photo.current) fd.append("photo", photo.current, "crop.jpg");
      await postForm("/api/escalations", fd);
      setWaiting(true);
      setPhase("idle");
      await sayKey("escalated", {}, my);
      setPhase("idle");
    } catch (e) {
      if (e instanceof NetworkError) {
        await queueAdd(item);
        void refreshQueue();
        setPhase("idle");
        await sayKey("offline_saved", {}, my);
        setPhase("idle");
      } else {
        setNote("Could not reach the officer service.");
      }
    }
  }

  // ------------------------------------------------------------------ offline queue
  const refreshQueue = useCallback(async () => setQueued((await queueAll()).length), []);

  const flushQueue = useCallback(async () => {
    if (!isOnline()) return;
    const items = await queueAll();
    if (!items.length) return;
    for (const it of items as QueueItem[]) {
      try {
        if (it.type === "understand") {
          setLang(it.lang as Lang);
          ctx.current = it.context as Ctx;
          demoMode.current = !!it.demo;
          const my = ++epoch.current;
          setTranscript(it.transcript);
          setPhase("thinking");
          const res = await callUnderstand({ transcript: it.transcript, confidence: it.confidence, lang: it.lang, context: it.context, lat: it.lat, lon: it.lon });
          await queueDelete(it.id!);
          stopSpeaking();
          if (await sayKey("back_online", {}, my)) await applyResult(res, my);
        } else {
          const fd = new FormData();
          fd.append("device_id", device.current);
          fd.append("lang", it.lang);
          fd.append("transcript", it.transcript);
          fd.append("crop", it.crop);
          fd.append("reason", it.reason);
          if (it.lat != null) fd.append("lat", String(it.lat));
          if (it.lon != null) fd.append("lon", String(it.lon));
          if (it.photo) fd.append("photo", it.photo, "crop.jpg");
          await postForm("/api/escalations", fd);
          await queueDelete(it.id!);
          setWaiting(true);
        }
      } catch {
        break; // still offline, try again later
      }
    }
    void refreshQueue();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void refreshQueue();
    const goOnline = () => { setOnline(true); void flushQueue(); };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    const t = window.setInterval(() => { void flushQueue(); }, 5000);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      clearInterval(t);
    };
  }, [flushQueue, refreshQueue]);

  function toggleOffline(v: boolean) {
    net.simulateOffline = v;
    setOfflineSim(v);
    if (!v) void flushQueue();
  }

  // ------------------------------------------------------------------ officer reply polling (every 5 s)
  useEffect(() => {
    const seen = () => { try { return JSON.parse(localStorage.getItem("kv-seen") || "[]") as number[]; } catch { return []; } };
    const poll = async () => {
      if (!isOnline()) return;
      try {
        const d = await getJson<{ replies: { id: number; reply_text: string; reply_lang: SpeakLang }[]; open: number[] }>(`/api/replies?device_id=${device.current}`);
        setWaiting(d.open.length > 0);
        const s = seen();
        const fresh = d.replies.filter((r) => !s.includes(r.id));
        if (fresh.length) {
          const r = fresh[fresh.length - 1];
          try { localStorage.setItem("kv-seen", JSON.stringify([...s, ...fresh.map((x) => x.id)])); } catch { /* ignore */ }
          setVoiceNote({ id: r.id, text: r.reply_text, lang: r.reply_lang });
          setWaiting(d.open.length > 0);
          if (greeted.current) void playVoiceNote(r.reply_text, r.reply_lang, true);
        }
      } catch { /* offline or server down: try again in 5 s */ }
    };
    void poll();
    const t = window.setInterval(poll, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function playVoiceNote(text: string, l: SpeakLang, announce = false) {
    const my = ++epoch.current;
    stopSpeaking();
    setSpoken(text);
    if (announce) await speak(line("officer_replied", l), l);
    if (my !== epoch.current && announce) { /* interrupted */ }
    await speak(text, l);
    setPhase("idle");
  }

  // ------------------------------------------------------------------ buttons
  function onMic() {
    if (justGreeted.current) return; // the first tap only greets
    if (phase === "listening") {
      listener.current?.stop(); // tap again to finish early
      return;
    }
    silences.current = 0;
    void startTurn();
  }

  /** Yes / No buttons: same effect as saying avunu / kaadu. */
  function tapYesNo(yes: boolean) {
    const my = ++epoch.current;
    stopSpeaking();
    listener.current?.stop();
    if (expect.current === "confirm") return void answerConfirm(yes, my);
    expect.current = null;
    setChoice(null);
    if (yes) void doEscalate(escReason.current, my);
    else void endConversation(my, true);
  }

  function newConversation() {
    ctx.current = freshCtx();
    expect.current = null;
    setCard(null);
    setChoice(null);
    setTranscript("");
    setWeatherChip("");
  }

  function runDemo(d: Demo) {
    epoch.current++;
    stopSpeaking();
    stopBargeMonitor();
    listener.current?.stop();
    newConversation();
    setTraces([]);
    setShowTrace(true);
    setDemoOpen(false);
    demoMode.current = true;
    autoOfficer.current = !!d.autoOfficer;
    setLang(d.lang);
    clearMocks();
    queueMock(...d.steps);
    if (d.goOffline) toggleOffline(true);
    greeted.current = true;
    void startTurn();
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    const blob = await compressPhoto(file);
    photo.current = blob;
    setPhotoUrl(URL.createObjectURL(blob));
    if (choice === "noise_offer") void doEscalate("noisy_audio_photo_only", ++epoch.current);
  }

  const speakName = (l: Lang) => {
    epoch.current++;
    stopSpeaking();
    setLang(l);
    void speak(LANGS[l].name, l);
  };

  // ------------------------------------------------------------------ render
  const L = lang;
  const listening = phase === "listening";
  const thinking = phase === "thinking";
  const sttOk = browserSttSupported() || providers.stt === "sarvam";

  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col gap-3 px-3 pb-6 pt-3">
      {(!online || offlineSim) && (
        <div className="rounded-xl bg-red-700 px-3 py-2 text-center text-lg font-bold text-white">
          📴 {offlineSim ? "Offline (simulated)" : "Offline"}{queued > 0 ? ` · ${queued} ${ui("saved_offline", L)}` : ""}
        </div>
      )}
      {queued > 0 && online && !offlineSim && (
        <div className="rounded-xl bg-amber-500 px-3 py-2 text-center font-bold">⏳ {queued} · {ui("saved_offline", L)}</div>
      )}

      <header className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold leading-tight text-green-900">
          Kisan Vaani<br /><span className="text-base font-bold">కిసాన్ వాణి · किसान वाणी</span>
        </h1>
        <button data-nogreet onClick={() => setDemoOpen(true)} className="min-h-[56px] rounded-2xl border-2 border-green-900 bg-white px-4 text-lg font-extrabold text-green-900 active:bg-green-100">
          🎬 {ui("demo", L)}
        </button>
      </header>

      <div className="rounded-lg bg-amber-100 px-3 py-1 text-center text-xs font-semibold text-amber-900">
        Demo knowledge base · not agronomic advice · follow the label, wear gloves
      </div>

      <div className="flex justify-center gap-2">
        {(Object.keys(LANGS) as Lang[]).map((l) => (
          <button key={l} onClick={() => speakName(l)}
            className={`min-h-[56px] flex-1 rounded-full border-2 px-3 text-xl font-extrabold ${L === l ? "border-green-950 bg-green-800 text-white" : "border-green-800 bg-white text-green-900"}`}>
            {LANGS[l].name}
          </button>
        ))}
      </div>

      {/* transcript strip */}
      <div className="flex min-h-[64px] items-center gap-2 rounded-2xl border-2 border-slate-300 bg-white px-2 py-2">
        <button aria-label="Replay" disabled={!transcript} onClick={() => { epoch.current++; stopSpeaking(); void speak(transcript, L); }}
          className="h-12 w-12 shrink-0 rounded-full bg-slate-200 text-2xl disabled:opacity-30">▶️</button>
        <div className="flex-1 text-xl font-semibold leading-snug">
          {transcript || <span className="text-slate-400">{ui("you_said", L)} …</span>}
        </div>
      </div>
      {spoken && <div className="px-2 text-center text-base text-slate-700">🔊 {spoken}</div>}
      {noVoice && <div className="rounded-lg bg-slate-200 px-3 py-1 text-center text-sm text-slate-800">🔇 {ui("no_voice", L)}</div>}
      {note && <div className="rounded-lg bg-red-100 px-3 py-2 text-center text-sm font-semibold text-red-900">{note}</div>}

      {/* mic row */}
      <div className="flex items-center justify-center gap-6 py-2">
        <button aria-label="Camera" onClick={() => fileInput.current?.click()}
          className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-slate-400 bg-white text-3xl active:bg-slate-100">
          {photoUrl ? <img src={photoUrl} alt="" className="h-14 w-14 rounded-full object-cover" /> : "📷"}
        </button>
        <input ref={fileInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onPhoto(e.target.files?.[0])} />

        <button aria-label="Speak" onClick={onMic} disabled={thinking}
          className={`flex h-36 w-36 items-center justify-center rounded-full border-4 border-green-950 text-6xl text-white shadow-lg transition ${listening ? "pulse-ring bg-green-600" : "bg-green-800"} ${thinking ? "bg-slate-600" : ""}`}>
          {thinking ? <span className="h-14 w-14 animate-spin rounded-full border-8 border-white border-t-transparent" /> : listening ? "🎙️" : "🎤"}
        </button>

        <div className="w-16 text-center text-sm font-bold text-green-900">
          {listening ? ui("listening", L) : thinking ? ui("thinking", L) : ui("tap_to_speak", L)}
        </div>
      </div>
      {!sttOk && <div className="rounded-lg bg-amber-200 px-3 py-2 text-center text-sm font-semibold">This browser has no speech recognition. Use Chrome, or try 🎬 Demo.</div>}

      {/* yes / no, officer, photo choices */}
      {choice === "yesno" && (
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => tapYesNo(true)} className="min-h-[72px] rounded-2xl border-4 border-green-900 bg-green-200 text-2xl font-extrabold">✅ {ui("yes", L)}</button>
          <button onClick={() => tapYesNo(false)} className="min-h-[72px] rounded-2xl border-4 border-red-900 bg-red-200 text-2xl font-extrabold">❌ {ui("no", L)}</button>
        </div>
      )}
      {(choice === "noise_offer" || choice === "officer_offer") && (
        <div className="grid grid-cols-2 gap-3">
          {choice === "noise_offer" && (
            <button onClick={() => fileInput.current?.click()} className="min-h-[72px] rounded-2xl border-4 border-slate-700 bg-white text-xl font-extrabold">📷 {ui("photo", L)}</button>
          )}
          <button onClick={() => void doEscalate(escReason.current, ++epoch.current)}
            className={`min-h-[72px] rounded-2xl border-4 border-amber-700 bg-amber-200 text-xl font-extrabold ${choice === "officer_offer" ? "col-span-2" : ""}`}>👨‍🌾 {ui("officer", L)}</button>
        </div>
      )}

      {waiting && <div className="rounded-xl border-2 border-amber-600 bg-amber-100 px-3 py-3 text-center text-lg font-bold">⏳ {ui("waiting_officer", L)}</div>}

      {voiceNote && (
        <button onClick={() => void playVoiceNote(voiceNote.text, voiceNote.lang)}
          className="rounded-2xl border-4 border-blue-800 bg-blue-100 p-3 text-left active:bg-blue-200">
          <div className="text-lg font-extrabold text-blue-950">🎙 {ui("officer_replied", L)} ▶️</div>
          <div className="mt-1 text-xl font-semibold">{voiceNote.text}</div>
        </button>
      )}

      {/* reply card */}
      {card && (
        <div className="flex flex-col gap-2">
          <Row icon="🔍" label={ui("problem", L)} text={card.problem} cls="border-amber-600 bg-amber-100" />
          <Row icon="✅" label={ui("today", L)} text={card.today} cls="border-green-700 bg-green-100" />
          <Row icon="⛔" label={ui("avoid", L)} text={card.avoid} cls="border-red-700 bg-red-100" />
          {card.safety && <Row icon="🧤" label="" text={card.safety} cls="border-slate-500 bg-slate-100" />}
          <div className="flex items-center justify-between px-1 text-xs text-slate-600">
            <span>🧤 {ui("safety_footer", L)}</span>
            <span>{weatherChip}</span>
          </div>
          <div className="px-1 text-xs text-slate-500">{card.source}</div>
          <div className="grid grid-cols-3 gap-2">
            <button onClick={() => void repeatReply(1)} className="min-h-[80px] rounded-2xl border-4 border-green-900 bg-white text-lg font-extrabold">🔁<br />{ui("repeat", L)}</button>
            <button onClick={() => void repeatReply(0.75)} className="min-h-[80px] rounded-2xl border-4 border-green-900 bg-white text-lg font-extrabold">🐢<br />{ui("slower", L)}</button>
            <button onClick={() => { escReason.current = "farmer_request"; void doEscalate("farmer_request", ++epoch.current); }}
              className="min-h-[80px] rounded-2xl border-4 border-amber-700 bg-amber-200 text-base font-extrabold">👨‍🌾<br />{ui("officer", L)}</button>
          </div>
        </div>
      )}

      {/* trace panel */}
      {traces.length > 0 && showTrace && (
        <div className="rounded-2xl border-2 border-indigo-700 bg-indigo-50 p-3 text-sm">
          <div className="mb-1 flex items-center justify-between">
            <b className="text-indigo-900">🔎 How I decided</b>
            <button className="text-xs underline" onClick={() => setShowTrace(false)}>hide</button>
          </div>
          {traces.map((t, i) => (
            <div key={t.id} className="mb-2 border-t border-indigo-200 pt-1">
              <div className="text-xs font-bold text-indigo-700">Turn {i + 1}{t.demo ? " · demo input" : ""}</div>
              {t.steps.map((s, j) => (
                <div key={j} className="mb-0.5"><b>{j + 1}. {s.step}:</b> <span className="text-slate-800">{s.detail}</span></div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* footer */}
      <footer className="mt-2 flex flex-col gap-1 border-t border-slate-300 pt-2 text-[11px] text-slate-600">
        <div>
          STT: {health?.stt ?? "browser"} · TTS: {health?.tts ?? "browser"} · AI: {health?.understanding ?? "rules"} · Weather: Open-Meteo · KB: demo data
          {health && !health.keys.sarvam && " · Sarvam: key not set"}
          {health && health.llm === "none" && " · LLM: key not set"}
          {!health && " · API not reachable"}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>📍 {located ? "your location" : "Warangal (default)"}</span>
          <label className="flex items-center gap-1"><input type="checkbox" checked={offlineSim} onChange={(e) => toggleOffline(e.target.checked)} /> simulate offline</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={bargeIn} onChange={(e) => setBargeIn(e.target.checked)} /> voice barge-in</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={showTrace} onChange={(e) => setShowTrace(e.target.checked)} /> trace</label>
          <a className="underline" href="/officer">officer view</a>
        </div>
      </footer>

      {demoOpen && <DemoSheet onClose={() => setDemoOpen(false)} onRun={runDemo} />}
    </div>
  );
}

function Row({ icon, label, text, cls }: { icon: string; label: string; text: string; cls: string }) {
  return (
    <div className={`flex items-start gap-3 rounded-2xl border-4 p-3 ${cls}`}>
      <div className="text-4xl leading-none">{icon}</div>
      <div>
        {label && <div className="text-sm font-extrabold uppercase tracking-wide text-slate-700">{label}</div>}
        <div className="text-xl font-semibold leading-snug">{text}</div>
      </div>
    </div>
  );
}

function DemoSheet({ onClose, onRun }: { onClose: () => void; onRun: (d: Demo) => void }) {
  const [more, setMore] = useState(false);
  const item = (d: Demo) => (
    <button key={d.id} data-nogreet onClick={() => onRun(d)} className="flex w-full items-start gap-3 rounded-2xl border-4 border-green-900 bg-white p-3 text-left active:bg-green-100">
      <span className="text-4xl">{d.icon}</span>
      <span>
        <span className="block text-lg font-extrabold">{d.title}</span>
        <span className="block text-sm text-slate-700">{d.hint}</span>
      </span>
    </button>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={onClose}>
      <div className="max-h-[90%] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[#fffdf5] p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xl font-extrabold">🎬 Demo: no microphone needed</h2>
          <button data-nogreet onClick={onClose} className="h-12 w-12 rounded-full bg-slate-200 text-2xl">✕</button>
        </div>
        <p className="mb-3 text-sm text-slate-700">Each scenario injects a transcript and confidence instead of the mic, then runs the real pipeline with a step-by-step trace.</p>
        <div className="flex flex-col gap-2">{MAIN_DEMOS.map(item)}</div>
        <button data-nogreet onClick={() => setMore(!more)} className="mt-3 w-full rounded-xl border-2 border-slate-400 py-3 font-bold">{more ? "▲" : "▼"} More failure paths</button>
        {more && <div className="mt-2 flex flex-col gap-2">{MORE_DEMOS.map(item)}</div>}
      </div>
    </div>
  );
}
