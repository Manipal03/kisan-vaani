import { useCallback, useEffect, useRef, useState } from "react";
import prompts from "./i18n/prompts.json";
import {
  LANGS, Lang, SpeakLang, ListenResult, browserSttSupported, browserVoiceAvailable, clearMocks, hasMocks, listen,
  providers, queueMock, speak, startBargeMonitor, stopBargeMonitor, stopSpeaking,
} from "./voice";
import { Health, NetworkError, getJson, isOnline, net, postForm, postJson } from "./api";
import { QueueItem, queueAdd, queueAll, queueDelete } from "./offline";
import { Demo, MAIN_DEMOS, MORE_DEMOS } from "./demos";
import { AUTHOR, BottomNav, WORK_URL } from "./nav";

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
interface Card {
  problem: string; today: string; avoid: string; safety: string; source: string; entryId: string; generic: boolean;
  matched?: string[]; sure?: "high" | "mid"; score?: number; rain?: { past: number; next: number } | null;
}
interface DiaryEntry { t: number; lang: Lang; transcript: string; problem: string; today: string; avoid: string; id: string; generic: boolean }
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
  const [level, setLevel] = useState(0);
  const [photoNote, setPhotoNote] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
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
  const [diary, setDiary] = useState<DiaryEntry[]>([]);
  const [diaryOpen, setDiaryOpen] = useState(false);
  const [openIds, setOpenIds] = useState<number[]>([]);
  const [hideWait, setHideWait] = useState(false);
  const [keyCheck, setKeyCheck] = useState<Record<string, any> | "loading" | "error" | null>(null);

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
  const lastRes = useRef<{ trace: TraceStep[]; match: unknown } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const device = useRef(deviceId());

  bargeRef.current = bargeIn;

  const setLang = (l: Lang) => {
    langRef.current = l;
    setLangState(l);
    try { localStorage.setItem("kv-lang", l); } catch { /* ignore */ }
  };

  // opened from the About page's "Try the live demo" button
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("demo");
    if (!v) return;
    const d = [...MAIN_DEMOS, ...MORE_DEMOS].find((x) => x.id === v);
    if (d) window.setTimeout(() => runDemo(d), 500); // straight into a working demo
    else setDemoOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------------ health + voices
  useEffect(() => {
    getJson<Health>("/api/health").then((h) => {
      setHealth(h);
      providers.stt = h.stt;
      providers.tts = h.tts;
      setNoVoice(providers.tts === "browser" && !browserVoiceAvailable(langRef.current)); // Sarvam voice needs no system voice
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
    const l = listen(langRef.current, { onInterim: setInterim, onLevel: setLevel });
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
    if (r.silence || !r.transcript.trim()) {
      setLevel(0);
      if (r.noSound) setNote("No sound reached the microphone. Check that the browser has microphone permission and that the right microphone is selected.");
      return handleSilence(my);
    }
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

  async function runUnderstand(transcriptText: string, confidence: number | null, my: number, sttLang?: string, photoFields?: unknown) {
    setPhase("thinking");
    const body = {
      transcript: transcriptText, confidence, lang: langRef.current, context: ctx.current,
      lat: loc.current?.lat ?? null, lon: loc.current?.lon ?? null, stt_lang: sttLang ?? null, photo_fields: photoFields ?? null, strict_noise: demoMode.current,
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
    setPhase("idle"); // thinking is over; say() and startTurn() set the next state
    ctx.current = { fields: res.fields, asked: res.asked, noise_fails: res.noise_fails, text: res.text, confirmed: false };
    lastRes.current = { trace: res.trace, match: res.match ?? null };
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
        const generic = r.generic_key ? line(r.generic_key, L) : "";
        const w = res.weather;
        setCard({
          problem, today: r.today, avoid: r.avoid, safety, source: r.source, entryId: r.entry_id, generic: !!generic,
          matched: r.matched, sure: r.sure, score: r.score, rain: w?.ok ? { past: w.past_mm, next: w.next_mm } : null,
        });
        addDiary({ t: Date.now(), lang: L, transcript: ctx.current.text || transcript, problem, today: r.today, avoid: r.avoid, id: r.entry_id, generic: !!generic });
        setWeatherChip(w?.ok ? `🌧 ${w.past_mm} mm ← → ${w.next_mm} mm` : "");
        lastReply.current = [generic, problem, r.today, r.avoid, safety].filter(Boolean);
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
    const summary = JSON.stringify({
      fields: ctx.current.fields, match: lastRes.current?.match ?? null,
      notes: (lastRes.current?.trace ?? []).map((x) => `${x.step}: ${x.detail}`),
    });
    setHideWait(false);
    const item = {
      type: "escalation" as const, summary, lang: langRef.current, transcript: ctx.current.text, crop: ctx.current.fields?.crop ?? "",
      lat: loc.current?.lat ?? null, lon: loc.current?.lon ?? null, reason, photo: photo.current,
    };
    try {
      const fd = new FormData();
      fd.append("device_id", device.current);
      fd.append("lang", item.lang);
      fd.append("transcript", item.transcript);
      fd.append("crop", item.crop);
      fd.append("reason", reason);
      fd.append("summary", summary);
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
          fd.append("summary", it.summary ?? "");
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
        setOpenIds(d.open);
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
    if (choice === "noise_offer") {
      void doEscalate("noisy_audio_photo_only", ++epoch.current);
      return;
    }
    // Let a vision model read the photo; what it sees feeds the same knowledge-base match as speech.
    const my = ++epoch.current;
    stopSpeaking();
    listener.current?.stop();
    setPhotoBusy(true);
    setPhase("thinking");
    setNote("");
    try {
      const fd = new FormData();
      fd.append("photo", blob, "crop.jpg");
      fd.append("lang", langRef.current);
      const res = await postForm<any>("/api/photo", fd);
      setPhotoBusy(false);
      if (my !== epoch.current) return;
      setPhotoNote(res.note || "");
      if (res.available && res.has_fields) {
        await runUnderstand("", null, my, undefined, res.fields);
        return;
      }
      setPhase("idle");
      await sayKey("photo_saved", {}, my); // no vision key, or nothing recognisable: kept for the officer
    } catch (e) {
      setPhotoBusy(false);
      setPhase("idle");
      if (e instanceof NetworkError) await sayKey("offline_saved", {}, my);
      else setNote("Could not read the photo. It stays attached for the officer.");
    }
  }

  const speakName = (l: Lang) => {
    epoch.current++;
    stopSpeaking();
    setLang(l);
    void speak(LANGS[l].name, l);
  };

  // ------------------------------------------------------------------ diary (kept on this phone only)
  function readDiary(): DiaryEntry[] {
    try { return JSON.parse(localStorage.getItem("kv-diary") || "[]"); } catch { return []; }
  }
  function addDiary(e: DiaryEntry) {
    const list = [e, ...readDiary()].slice(0, 30);
    setDiary(list);
    try { localStorage.setItem("kv-diary", JSON.stringify(list)); } catch { /* storage blocked: fine */ }
  }
  function openDiaryEntry(e: DiaryEntry) {
    epoch.current++;
    stopSpeaking();
    setDiaryOpen(false);
    setLang(e.lang);
    setTranscript(e.transcript);
    setCard({ problem: e.problem, today: e.today, avoid: e.avoid, safety: "", source: "From your diary · " + new Date(e.t).toLocaleDateString(), entryId: e.id, generic: e.generic });
    lastReply.current = [e.problem, e.today, e.avoid];
    window.scrollTo({ top: 400, behavior: "smooth" });
  }

  async function testKeys() {
    setKeyCheck("loading");
    try { setKeyCheck(await getJson<Record<string, any>>("/api/providers/check")); } catch { setKeyCheck("error"); }
  }

  // ------------------------------------------------------------------ render
  const L = lang;
  const listening = phase === "listening";
  const thinking = phase === "thinking";
  const speaking = phase === "speaking";
  const sttOk = browserSttSupported() || providers.stt === "sarvam";
  const stateLabel = listening ? ui("listening", L) : thinking ? ui("thinking", L) : speaking ? "🔊" : ui("tap_to_speak", L);
  const empty = !transcript && !spoken && !card;
  const pct = card?.score != null ? Math.round(card.score * 100) : null;

  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col pb-20">
      {(!online || offlineSim) && (
        <div className="bg-red-700 px-3 py-2 text-center text-base font-bold text-white">
          📴 {offlineSim ? "Offline (simulated)" : "Offline"}{queued > 0 ? ` · ${queued} ${ui("saved_offline", L)}` : ""}
        </div>
      )}
      {queued > 0 && online && !offlineSim && (
        <div className="bg-amber-400 px-3 py-2 text-center font-bold">⏳ {queued} · {ui("saved_offline", L)}</div>
      )}

      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 bg-gradient-to-r from-green-900 to-emerald-700 px-4 py-3 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-2xl shadow">🌾</div>
          <div>
            <div className="text-xl font-extrabold leading-none tracking-tight">Kisan Vaani</div>
            <div className="mt-0.5 text-[13px] text-green-100">కిసాన్ వాణి · किसान वाणी</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button data-nogreet aria-label="Diary" onClick={() => { setDiary(readDiary()); setDiaryOpen(true); }}
            className="flex h-11 items-center gap-1 rounded-full bg-white/15 px-3 text-base font-bold ring-1 ring-white/50 active:bg-white/30">
            📒<span className="hidden min-[400px]:inline">{ui("diary", L)}</span>
          </button>
          <button data-nogreet onClick={() => setDemoOpen(true)}
            className="h-11 rounded-full bg-white/15 px-3 text-base font-bold ring-1 ring-white/50 active:bg-white/30">
            🎬 {ui("demo", L)}
          </button>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-3 px-3 pb-4 pt-3">
        {/* language switch */}
        <div className="grid grid-cols-4 gap-1 rounded-2xl bg-white p-1 shadow ring-1 ring-green-200">
          {(Object.keys(LANGS) as Lang[]).map((l) => (
            <button key={l} onClick={() => speakName(l)}
              className={`min-h-[52px] rounded-xl text-lg font-extrabold transition ${L === l ? "bg-green-800 text-white shadow" : "text-green-900 active:bg-green-100"}`}>
              {LANGS[l].name}
            </button>
          ))}
        </div>

        {/* first-visit hero: what it does, what to say */}
        {empty && (
          <div className="overflow-hidden rounded-3xl bg-white shadow ring-1 ring-green-100">
            <div className="bg-gradient-to-br from-amber-100 via-lime-50 to-green-100 p-4 text-center">
              <div className="text-2xl font-extrabold leading-snug text-green-950">{ui("hint", L)}</div>
              <div className="mt-2 text-3xl leading-relaxed tracking-wide">🍅 🌶️ 🌾 🌽 🥜 🍆 🧅 🥔 🍌 🥭 🥥 🥒</div>
              <div className="text-sm font-semibold text-green-900/70">{ui("any_crop", L)}</div>
            </div>
            <div className="grid grid-cols-3 divide-x divide-green-100 border-t border-green-100 text-center">
              {[["🎤", "step_speak"], ["🔎", "step_check"], ["🔊", "step_hear"]].map(([icon, k], i) => (
                <div key={k} className="px-1 py-3">
                  <div className="text-2xl">{icon}</div>
                  <div className="text-sm font-extrabold text-slate-800">{i + 1}. {ui(k, L)}</div>
                </div>
              ))}
            </div>
            <div className="border-t border-green-100 bg-slate-50 p-3">
              <div className="mb-1 text-xs font-extrabold uppercase tracking-wider text-slate-500">{ui("try_saying", L)}</div>
              {["ex1", "ex2"].map((k) => (
                <div key={k} className="mb-1 flex items-start gap-2 rounded-xl bg-white px-3 py-2 text-lg font-semibold leading-snug shadow-sm ring-1 ring-slate-200">
                  <span>🗣️</span><span>“{ui(k, L)}”</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* conversation */}
        <div className="flex flex-col gap-2">
          {spoken && (
            <div className="flex items-end gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-800 text-lg">🌾</div>
              <div className="rounded-2xl rounded-bl-sm bg-white px-4 py-3 text-lg leading-snug shadow ring-1 ring-slate-200">{spoken}</div>
            </div>
          )}
          {transcript && (
            <div className="flex items-end justify-end gap-2">
              <div className="rounded-2xl rounded-br-sm bg-green-700 px-4 py-3 text-xl font-semibold leading-snug text-white shadow">{transcript}</div>
              <button aria-label="Replay" onClick={() => { epoch.current++; stopSpeaking(); void speak(transcript, L); }}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-lg shadow ring-1 ring-slate-200 active:bg-slate-100">▶️</button>
            </div>
          )}
        </div>

        {noVoice && <div className="rounded-xl bg-slate-100 px-3 py-2 text-center text-sm text-slate-700 ring-1 ring-slate-200">🔇 {ui("no_voice", L)}</div>}
        {note && <div className="rounded-xl bg-red-100 px-3 py-2 text-center text-sm font-semibold text-red-900">{note}</div>}
        {!sttOk && <div className="rounded-xl bg-amber-100 px-3 py-2 text-center text-sm font-semibold text-amber-900">This browser has no speech recognition. Use Chrome, or try 🎬 Demo.</div>}

        {/* mic row: camera, mic, officer */}
        <div className="flex items-start justify-center gap-5 pt-1">
          <div className="flex w-20 flex-col items-center gap-1 pt-12">
            <button aria-label="Camera" onClick={() => fileInput.current?.click()}
              className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-white text-3xl shadow ring-2 ring-slate-300 active:bg-slate-100">
              {photoUrl ? <img src={photoUrl} alt="" className="h-full w-full object-cover" /> : "📷"}
            </button>
            <span className="text-xs font-bold text-slate-600">{photoUrl ? "✔ " : ""}{ui("photo", L)}</span>
          </div>
          <input ref={fileInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onPhoto(e.target.files?.[0])} />

          <div className="flex flex-col items-center gap-2">
            <div className="relative flex h-44 w-44 items-center justify-center">
              {listening && <span className="absolute inset-0 animate-ping rounded-full bg-red-400/40" />}
              <span className={`absolute inset-2 rounded-full ${listening ? "bg-red-200/70" : "bg-green-200/60"}`} />
              <button aria-label="Speak" onClick={onMic} disabled={thinking}
                className={`relative flex h-36 w-36 items-center justify-center rounded-full border-[6px] border-white text-6xl text-white shadow-xl transition active:scale-95 ${thinking ? "bg-slate-600" : listening ? "pulse-ring bg-red-600" : "bg-gradient-to-b from-green-600 to-green-800"}`}>
                {thinking ? <span className="h-14 w-14 animate-spin rounded-full border-8 border-white border-t-transparent" /> : listening ? "🎙️" : "🎤"}
              </button>
            </div>
            <div className={`flex items-center gap-2 rounded-full px-4 py-1 text-lg font-extrabold ${listening ? "bg-red-100 text-red-800" : speaking ? "bg-sky-100 text-sky-900" : "bg-green-100 text-green-900"}`}>
              {(listening || speaking) && <Bars />}
              {stateLabel}
            </div>
          </div>

          <div className="flex w-20 flex-col items-center gap-1 pt-12">
            <button aria-label="Officer" onClick={() => { escReason.current = "farmer_request"; void doEscalate("farmer_request", ++epoch.current); }}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-amber-100 text-3xl shadow ring-2 ring-amber-500 active:bg-amber-200">👨‍🌾</button>
            <span className="text-center text-xs font-bold leading-tight text-slate-600">{ui("officer", L)}</span>
          </div>
        </div>

        {listening && providers.stt === "sarvam" && (
          <div className="mx-auto flex w-56 items-center gap-2 text-xs font-bold text-slate-600">
            🎚
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-red-500 transition-all duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
            </div>
          </div>
        )}
        {(photoBusy || photoNote) && (
          <div className="flex items-start gap-3 rounded-2xl bg-white p-3 shadow ring-1 ring-slate-200">
            {photoUrl && <img src={photoUrl} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />}
            <div className="min-w-0">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">📷 {ui("photo_note", L)}</div>
              <div className="text-base leading-snug text-slate-800">{photoBusy ? ui("thinking", L) : photoNote}</div>
            </div>
          </div>
        )}

        {/* yes / no, officer, photo choices */}
        {choice === "yesno" && (
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => tapYesNo(true)} className="min-h-[76px] rounded-2xl bg-green-600 text-2xl font-extrabold text-white shadow active:bg-green-700">✅ {ui("yes", L)}</button>
            <button onClick={() => tapYesNo(false)} className="min-h-[76px] rounded-2xl bg-red-600 text-2xl font-extrabold text-white shadow active:bg-red-700">❌ {ui("no", L)}</button>
          </div>
        )}
        {(choice === "noise_offer" || choice === "officer_offer") && (
          <div className="grid grid-cols-2 gap-3">
            {choice === "noise_offer" && (
              <button onClick={() => fileInput.current?.click()} className="min-h-[76px] rounded-2xl bg-white text-xl font-extrabold shadow ring-2 ring-slate-400 active:bg-slate-100">📷 {ui("photo", L)}</button>
            )}
            <button onClick={() => void doEscalate(escReason.current, ++epoch.current)}
              className={`min-h-[76px] rounded-2xl bg-amber-400 text-xl font-extrabold shadow active:bg-amber-500 ${choice === "officer_offer" ? "col-span-2" : ""}`}>👨‍🌾 {ui("officer", L)}</button>
          </div>
        )}

        {waiting && !hideWait && (
          <div className="relative rounded-2xl bg-amber-50 px-4 py-3 ring-2 ring-amber-400">
            <button aria-label="Hide" onClick={() => setHideWait(true)} className="absolute right-2 top-2 h-8 w-8 rounded-full bg-white/80 text-sm text-slate-600">✕</button>
            <div className="flex items-center gap-2 pr-8 text-lg font-extrabold text-amber-950">
              <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-amber-500" />
              {fill(ui("waiting_title", L), { id: openIds.map((i) => "#" + i).join(" ") })}
            </div>
            <div className="mt-1 text-base text-amber-900">{ui("waiting_sub", L)}</div>
          </div>
        )}

        {voiceNote && (
          <button onClick={() => void playVoiceNote(voiceNote.text, voiceNote.lang)}
            className="rounded-3xl bg-blue-50 p-4 text-left shadow ring-2 ring-blue-500 active:bg-blue-100">
            <div className="flex items-center gap-2 text-lg font-extrabold text-blue-950">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-white">▶</span> 🎙 {ui("officer_replied", L)}
            </div>
            <div className="mt-2 text-xl font-semibold leading-snug">{voiceNote.text}</div>
          </button>
        )}

        {/* reply card */}
        {card && (
          <div className="flex flex-col gap-2 rounded-3xl bg-white p-3 shadow-lg ring-1 ring-slate-200">
            {card.generic && (
              <div className="rounded-xl bg-indigo-50 px-3 py-1.5 text-center text-sm font-bold text-indigo-900 ring-1 ring-indigo-200">🌐 {ui("general_advice", L)}</div>
            )}
            <Row icon="🔍" label={ui("problem", L)} text={card.problem} tone="amber" />
            <Row icon="✅" label={ui("today", L)} text={card.today} tone="green" />
            <Row icon="⛔" label={ui("avoid", L)} text={card.avoid} tone="red" />
            {card.safety && <Row icon="🧤" label="" text={card.safety} tone="slate" />}

            {/* the detail layer: why, how sure, weather, what to watch */}
            {(card.matched?.length || pct != null || card.rain) && (
              <div className="mt-1 flex flex-col gap-2 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
                {pct != null && (
                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      <span>🎯 {ui("how_sure", L)}</span>
                      <span className="text-slate-700">{card.sure === "high" ? ui("sure_high", L) : ui("sure_mid", L)} · {pct}%</span>
                    </div>
                    <div className="h-3 overflow-hidden rounded-full bg-slate-200">
                      <div className={`h-full rounded-full ${card.sure === "high" ? "bg-green-600" : "bg-amber-500"}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )}
                {card.matched && card.matched.length > 0 && (
                  <div>
                    <div className="mb-1 text-xs font-extrabold uppercase tracking-wider text-slate-500">🧩 {ui("why", L)}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {card.matched.map((m) => (
                        <span key={m} className="rounded-full bg-green-100 px-3 py-1 text-base font-semibold text-green-900 ring-1 ring-green-300">✔ {m}</span>
                      ))}
                    </div>
                  </div>
                )}
                {card.rain && (
                  <div>
                    <div className="mb-1 text-xs font-extrabold uppercase tracking-wider text-slate-500">🌦 {ui("rain_label", L)}</div>
                    <div className="grid grid-cols-2 gap-2 text-center">
                      <div className="rounded-xl bg-sky-100 py-1.5 ring-1 ring-sky-200"><div className="text-lg font-extrabold text-sky-900">{card.rain.past} mm</div><div className="text-[11px] font-semibold text-sky-800">{ui("rain_past_label", L)}</div></div>
                      <div className="rounded-xl bg-sky-100 py-1.5 ring-1 ring-sky-200"><div className="text-lg font-extrabold text-sky-900">{card.rain.next} mm</div><div className="text-[11px] font-semibold text-sky-800">{ui("rain_next_label", L)}</div></div>
                    </div>
                  </div>
                )}
                <div className="text-base font-semibold leading-snug text-slate-800">👀 {ui("check_again", L)}<br />📞 {ui("watch", L)}</div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-1 px-1 text-xs text-slate-500">
              <span>🧤 {ui("safety_footer", L)}</span>
              <span className="text-[11px] text-slate-400">{card.source}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button onClick={() => void repeatReply(1)} className="min-h-[76px] rounded-2xl bg-green-50 text-base font-extrabold text-green-900 ring-2 ring-green-700 active:bg-green-100"><span className="text-2xl">🔁</span><br />{ui("repeat", L)}</button>
              <button onClick={() => void repeatReply(0.75)} className="min-h-[76px] rounded-2xl bg-green-50 text-base font-extrabold text-green-900 ring-2 ring-green-700 active:bg-green-100"><span className="text-2xl">🐢</span><br />{ui("slower", L)}</button>
              <button onClick={() => { escReason.current = "farmer_request"; void doEscalate("farmer_request", ++epoch.current); }}
                className="min-h-[76px] rounded-2xl bg-amber-100 text-sm font-extrabold text-amber-950 ring-2 ring-amber-600 active:bg-amber-200"><span className="text-2xl">👨‍🌾</span><br />{ui("officer", L)}</button>
            </div>
          </div>
        )}

        {/* trace panel */}
        {traces.length > 0 && showTrace && (
          <div className="rounded-2xl bg-indigo-50 p-3 text-sm ring-2 ring-indigo-300">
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
      </main>

      {/* footer */}
      <footer className="border-t border-green-200 bg-white/70 px-3 py-3 text-[11px] text-slate-600">
        <div className="mb-2 rounded-lg bg-amber-100 px-2 py-1 text-center font-semibold text-amber-900">
          Demo knowledge base · not agronomic advice · follow the label, wear gloves
        </div>
        <div className="mb-2 text-center">
          Built by <b>{AUTHOR.name}</b> · <a className="underline" href={AUTHOR.linkedin} target="_blank" rel="noreferrer">LinkedIn</a> · <a className="underline" href={AUTHOR.x} target="_blank" rel="noreferrer">X</a> · <a className="underline" href={AUTHOR.github} target="_blank" rel="noreferrer">GitHub</a> · <a className="underline" href={WORK_URL}>Work with me</a>
        </div>
        <div className="flex flex-wrap gap-1">
          {[`STT: ${health?.stt === "sarvam" ? health.models?.stt : "browser"}`, `TTS: ${health?.tts === "sarvam" ? health.models?.tts : "browser"}`, `AI: ${health?.llm && health.llm !== "none" ? health.models?.llm : "rules"}`, "Weather: Open-Meteo", "KB: demo data"].map((x) => (
            <span key={x} className="rounded-full bg-slate-100 px-2 py-0.5 ring-1 ring-slate-200">{x}</span>
          ))}
          {health && !health.keys.sarvam && <span className="rounded-full bg-slate-100 px-2 py-0.5 ring-1 ring-slate-200">Sarvam: key not set</span>}
          {health && health.llm === "none" && <span className="rounded-full bg-slate-100 px-2 py-0.5 ring-1 ring-slate-200">LLM: key not set</span>}
          {!health && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">API not reachable</span>}
        </div>
        <details className="mt-2">
          <summary className="cursor-pointer font-bold text-slate-700">⚙ Developer toggles</summary>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>📍 {located ? "your location" : "Warangal (default)"}</span>
            <label className="flex items-center gap-1"><input type="checkbox" checked={offlineSim} onChange={(e) => toggleOffline(e.target.checked)} /> simulate offline</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={bargeIn} onChange={(e) => setBargeIn(e.target.checked)} /> voice barge-in</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={showTrace} onChange={(e) => setShowTrace(e.target.checked)} /> trace</label>
            <a className="underline" href="/officer">officer view</a>
          </div>
          <div className="mt-2">
            <button onClick={() => void testKeys()} className="rounded-full bg-indigo-700 px-3 py-1 text-xs font-bold text-white active:bg-indigo-800">🔑 Test my API keys</button>
            {keyCheck === "loading" && <span className="ml-2">checking…</span>}
            {keyCheck === "error" && <span className="ml-2 text-red-700">could not reach the API</span>}
            {keyCheck && typeof keyCheck === "object" && (
              <ul className="mt-1 space-y-0.5">
                {Object.entries(keyCheck).filter(([k]) => k !== "active").map(([k, v]: [string, any]) => (
                  <li key={k}>
                    {v.ok === true ? "✅" : v.ok === false ? "❌" : "⚪"} <b>{k.replace("_", " ")}</b> · {v.model} · {v.detail}{v.ms ? ` (${v.ms} ms)` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      </footer>

      <BottomNav lang={L} />
      {demoOpen && <DemoSheet onClose={() => setDemoOpen(false)} onRun={runDemo} />}
      {diaryOpen && <DiarySheet items={diary} lang={L} onClose={() => setDiaryOpen(false)} onOpen={openDiaryEntry} onClear={() => { try { localStorage.removeItem("kv-diary"); } catch { /* ignore */ } setDiary([]); }} />}
    </div>
  );
}

/** Seven bars that dance while the app is listening or speaking. */
function Bars() {
  return (
    <span className="flex h-6 items-center gap-[3px]" aria-hidden>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <span key={i} className="bar w-[3px] rounded-full bg-current" style={{ animationDelay: `${i * 0.11}s` }} />
      ))}
    </span>
  );
}

const TONES: Record<string, { box: string; chip: string }> = {
  amber: { box: "bg-amber-50 ring-amber-400", chip: "bg-amber-400" },
  green: { box: "bg-green-50 ring-green-500", chip: "bg-green-600" },
  red: { box: "bg-red-50 ring-red-400", chip: "bg-red-600" },
  slate: { box: "bg-slate-50 ring-slate-300", chip: "bg-slate-500" },
};

function Row({ icon, label, text, tone }: { icon: string; label: string; text: string; tone: string }) {
  const t = TONES[tone];
  return (
    <div className={`flex items-start gap-3 rounded-2xl p-3 ring-2 ${t.box}`}>
      <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-2xl text-white shadow ${t.chip}`}>{icon}</div>
      <div className="min-w-0">
        {label && <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600">{label}</div>}
        <div className="text-xl font-semibold leading-snug text-slate-900">{text}</div>
      </div>
    </div>
  );
}

function DiarySheet({ items, lang, onClose, onOpen, onClear }: { items: DiaryEntry[]; lang: Lang; onClose: () => void; onOpen: (e: DiaryEntry) => void; onClear: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={onClose}>
      <div className="max-h-[88%] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[#f4faf3] p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-extrabold">📒 {ui("diary", lang)}</h2>
          <button data-nogreet onClick={onClose} className="h-11 w-11 rounded-full bg-white text-xl shadow ring-1 ring-slate-300">✕</button>
        </div>
        {items.length === 0 && <p className="rounded-2xl bg-white p-4 text-lg text-slate-700 shadow">{ui("diary_empty", lang)}</p>}
        <div className="flex flex-col gap-2">
          {items.map((e) => (
            <button key={e.t} onClick={() => onOpen(e)} className="rounded-2xl bg-white p-3 text-left shadow ring-1 ring-slate-200 active:bg-green-50">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>{new Date(e.t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
                <span>{LANGS[e.lang].name}{e.generic ? " · 🌐" : ""}</span>
              </div>
              <div className="mt-1 text-lg font-bold leading-snug">{e.problem}</div>
              <div className="mt-0.5 text-sm text-slate-600">“{e.transcript}”</div>
            </button>
          ))}
        </div>
        {items.length > 0 && <button onClick={onClear} className="mt-3 w-full rounded-xl py-2 text-sm font-semibold text-slate-500 underline">Clear diary on this phone</button>}
      </div>
    </div>
  );
}

function DemoSheet({ onClose, onRun }: { onClose: () => void; onRun: (d: Demo) => void }) {
  const [more, setMore] = useState(false);
  const item = (d: Demo) => (
    <button key={d.id} data-nogreet onClick={() => onRun(d)}
      className="flex w-full items-start gap-3 rounded-2xl bg-white p-3 text-left shadow ring-2 ring-green-700 active:bg-green-50">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-100 text-3xl">{d.icon}</span>
      <span>
        <span className="block text-lg font-extrabold leading-tight">{d.title}</span>
        <span className="block text-sm text-slate-600">{d.hint}</span>
      </span>
    </button>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={onClose}>
      <div className="max-h-[90%] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[#f4faf3] p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xl font-extrabold">🎬 Demo: no microphone needed</h2>
          <button data-nogreet onClick={onClose} className="h-11 w-11 rounded-full bg-white text-xl shadow ring-1 ring-slate-300">✕</button>
        </div>
        <p className="mb-3 text-sm text-slate-600">Each scenario injects a transcript and confidence instead of the mic, then runs the real pipeline with a step-by-step trace.</p>
        <div className="flex flex-col gap-2">{MAIN_DEMOS.map(item)}</div>
        <button data-nogreet onClick={() => setMore(!more)} className="mt-3 w-full rounded-xl bg-white py-3 font-bold shadow ring-1 ring-slate-300">{more ? "▲" : "▼"} More: any crop and failure paths</button>
        {more && <div className="mt-2 flex flex-col gap-2">{MORE_DEMOS.map(item)}</div>}
      </div>
    </div>
  );
}
