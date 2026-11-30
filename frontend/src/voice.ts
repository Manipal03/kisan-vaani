// Voice layer: speech-to-text, text-to-speech and barge-in.
// Default is keyless (browser Web Speech API). If /api/health says Sarvam is active,
// we use it instead and silently fall back to the browser if anything fails.
import { apiFetch } from "./api";

export type Lang = "te" | "hi" | "ta" | "en";
export const LANGS: Record<Lang, { name: string; bcp: string }> = {
  te: { name: "తెలుగు", bcp: "te-IN" },
  hi: { name: "हिंदी", bcp: "hi-IN" },
  ta: { name: "தமிழ்", bcp: "ta-IN" },
  en: { name: "English", bcp: "en-IN" },
};

export type SpeakLang = Lang | "en";
const BCP: Record<SpeakLang, string> = { te: "te-IN", hi: "hi-IN", ta: "ta-IN", en: "en-IN" };

export interface ListenResult {
  transcript: string;
  confidence: number | null; // null = unknown (Web Speech often returns 0)
  silence?: boolean;
  error?: string; // "unsupported" | "denied" | "network" | "no-mic" | "stt-failed"
  detectedLang?: string; // e.g. "kn-IN" when Sarvam auto-detects
  noSound?: boolean; // silence AND the microphone delivered no signal at all
}

export const providers = { stt: "browser" as "browser" | "sarvam", tts: "browser" as "browser" | "sarvam" };

let providersReady: Promise<void> | null = null;
/** Ask the API which speech providers are active (Sarvam or the browser). Every page that speaks or listens calls this once. */
export function ensureProviders(): Promise<void> {
  if (!providersReady) {
    providersReady = fetch("/api/health")
      .then((r) => r.json())
      .then((h) => { providers.stt = h.stt; providers.tts = h.tts; })
      .catch(() => { providersReady = null; });
  }
  return providersReady;
}

// ---------- mock queue: demo mode injects transcripts here instead of using the mic ----------
const mockQueue: ListenResult[] = [];
export function queueMock(...r: ListenResult[]) {
  mockQueue.push(...r);
}
export function clearMocks() {
  mockQueue.length = 0;
}
export function hasMocks() {
  return mockQueue.length > 0;
}

// ---------- text to speech ----------
let cancelCurrent: (() => void) | null = null;
let audioEl: HTMLAudioElement | null = null;

function normLang(l: string) {
  return l.replace("_", "-").toLowerCase();
}

export function findVoice(lang: SpeakLang): SpeechSynthesisVoice | null {
  if (!("speechSynthesis" in window)) return null;
  const want = normLang(BCP[lang]);
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((v) => normLang(v.lang) === want) ||
    voices.find((v) => normLang(v.lang).startsWith(want.slice(0, 2))) ||
    null
  );
}

export function browserVoiceAvailable(lang: SpeakLang) {
  return !!findVoice(lang);
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.?!।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export type SpeakResult = "spoken" | "no-voice" | "cancelled";

export function stopSpeaking() {
  if (cancelCurrent) cancelCurrent();
  cancelCurrent = null;
}

export function isSpeaking() {
  return cancelCurrent !== null;
}

function speakBrowser(text: string, lang: SpeakLang, rate: number): Promise<SpeakResult> {
  return new Promise((resolve) => {
    const voice = findVoice(lang);
    if (!voice) return resolve("no-voice");
    const parts = splitSentences(text);
    let cancelled = false;
    let i = 0;
    cancelCurrent = () => {
      cancelled = true;
      window.speechSynthesis.cancel();
      resolve("cancelled");
    };
    const next = () => {
      if (cancelled) return;
      if (i >= parts.length) {
        cancelCurrent = null;
        return resolve("spoken");
      }
      const u = new SpeechSynthesisUtterance(parts[i++]);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = rate;
      let done = false;
      const advance = () => {
        if (done) return;
        done = true;
        clearTimeout(guard);
        next();
      };
      // some Android builds never fire onend; guard by text length
      const guard = window.setTimeout(advance, 3000 + u.text.length * 120 / rate);
      u.onend = advance;
      u.onerror = advance;
      window.speechSynthesis.speak(u);
    };
    window.speechSynthesis.cancel();
    next();
  });
}

async function speakSarvam(text: string, lang: SpeakLang, rate: number): Promise<SpeakResult> {
  const res = await apiFetch("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, lang: BCP[lang], pace: rate }),
  });
  if (!res.ok) throw new Error("tts " + res.status);
  const data = await res.json();
  return new Promise((resolve, reject) => {
    const a = new Audio(`data:${data.mime || "audio/wav"};base64,${data.audio}`);
    audioEl = a;
    cancelCurrent = () => {
      a.pause();
      resolve("cancelled");
    };
    a.onended = () => {
      cancelCurrent = null;
      resolve("spoken");
    };
    a.onerror = () => reject(new Error("audio"));
    a.play().catch(reject);
  });
}

export async function speak(text: string, lang: SpeakLang, rate = 1): Promise<SpeakResult> {
  await ensureProviders();
  stopSpeaking();
  if (providers.tts === "sarvam") {
    try {
      return await speakSarvam(text, lang, rate);
    } catch {
      /* fall back to the browser voice below */
    }
  }
  return speakBrowser(text, lang, rate);
}

// ---------- speech to text ----------
type SR = any;
function getSR(): SR | null {
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}
export function browserSttSupported() {
  return !!getSR();
}

export interface ListenOptions {
  silenceMs?: number; // stop this long after the last word (default 1500)
  noSpeechMs?: number; // give up if nothing is heard (default 6000)
  onInterim?: (text: string) => void;
  onLevel?: (level: number) => void; // 0..1 microphone level, for the on-screen meter
}

export interface Listener {
  promise: Promise<ListenResult>;
  stop: () => void;
}

function listenBrowser(lang: Lang, o: ListenOptions): Listener {
  const SRClass = getSR();
  let rec: SR;
  let stop = () => {};
  const promise = new Promise<ListenResult>((resolve) => {
    if (!SRClass) return resolve({ transcript: "", confidence: null, error: "unsupported" });
    rec = new SRClass();
    rec.lang = LANGS[lang].bcp;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalText = "";
    let interim = "";
    const confs: number[] = [];
    let finished = false;
    let silenceTimer: number | undefined;
    const noSpeechTimer = window.setTimeout(() => finish({ silence: true }), o.noSpeechMs ?? 6000);

    const finish = (extra: Partial<ListenResult> = {}) => {
      if (finished) return;
      finished = true;
      clearTimeout(silenceTimer);
      clearTimeout(noSpeechTimer);
      try {
        rec.abort();
      } catch {
        /* ignore */
      }
      const transcript = (finalText || interim).trim();
      const real = confs.filter((c) => c > 0);
      const confidence = real.length ? real.reduce((a, b) => a + b, 0) / real.length : null;
      resolve({ transcript, confidence, ...extra });
    };
    stop = () => finish();

    rec.onresult = (e: any) => {
      clearTimeout(noSpeechTimer);
      finalText = "";
      interim = "";
      confs.length = 0;
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          finalText += r[0].transcript + " ";
          confs.push(r[0].confidence);
        } else {
          interim += r[0].transcript;
        }
      }
      o.onInterim?.((finalText + interim).trim());
      clearTimeout(silenceTimer);
      silenceTimer = window.setTimeout(() => finish(), o.silenceMs ?? 1500);
    };
    rec.onerror = (e: any) => {
      if (e.error === "no-speech") return finish({ silence: true });
      if (e.error === "aborted") return;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") return finish({ error: "denied" });
      if (e.error === "network") return finish({ error: "network" });
      if (e.error === "audio-capture") return finish({ error: "no-mic" });
      finish({ error: String(e.error) });
    };
    rec.onend = () => finish();
    try {
      rec.start();
    } catch {
      finish({ error: "stt-failed" });
    }
  });
  return { promise, stop: () => stop() };
}

// Sarvam path: record with MediaRecorder, detect silence ourselves, upload to /api/stt.
function listenSarvam(lang: Lang, o: ListenOptions): Listener {
  let stopFn = () => {};
  const promise = (async (): Promise<ListenResult> => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      return { transcript: "", confidence: null, error: "denied" };
    }
    const ctx = new AudioContext();
    try { await ctx.resume(); } catch { /* some browsers start running already */ }
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    const mime = typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const started = Date.now();
    let lastVoice = 0;
    let heard = false;
    let peak = 0;
    let floor = 0.004; // room noise, learned in the first 350 ms
    const stopped = new Promise<void>((res) => {
      rec.onstop = () => res();
    });
    const tick = window.setInterval(() => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (const b of buf) sum += ((b - 128) / 128) ** 2;
      const rms = Math.sqrt(sum / buf.length);
      const now = Date.now();
      const elapsed = now - started;
      o.onLevel?.(Math.min(1, rms * 9));
      peak = Math.max(peak, rms);
      if (elapsed < 350) {
        floor = Math.min(0.03, Math.max(floor, rms));
        return;
      }
      // adaptive threshold: quiet laptop microphones still count as speech
      if (rms > Math.max(0.011, floor * 2.2)) {
        heard = true;
        lastVoice = now;
      }
      if (heard && now - lastVoice > (o.silenceMs ?? 1500)) rec.state === "recording" && rec.stop();
      if (!heard && elapsed > (o.noSpeechMs ?? 6000)) rec.state === "recording" && rec.stop();
      if (elapsed > 25000) rec.state === "recording" && rec.stop();
    }, 80);
    stopFn = () => rec.state === "recording" && rec.stop();
    rec.start(250);
    await stopped;
    clearInterval(tick);
    stream.getTracks().forEach((t) => t.stop());
    ctx.close();
    o.onLevel?.(0);
    // nothing but silence: do not waste an API call, and say whether any sound reached the mic at all
    if (!heard && peak < 0.01) return { transcript: "", confidence: null, silence: true, noSound: peak < 0.003 };
    try {
      const fd = new FormData();
      fd.append("audio", new Blob(chunks, { type: "audio/webm" }), "speech.webm");
      fd.append("lang", LANGS[lang].bcp);
      const res = await apiFetch("/api/stt", { method: "POST", body: fd });
      if (!res.ok) throw new Error("stt " + res.status);
      const d = await res.json();
      if (!(d.transcript || "").trim()) return { transcript: "", confidence: null, silence: true };
      return { transcript: d.transcript || "", confidence: null, detectedLang: d.language_code };
    } catch {
      return { transcript: "", confidence: null, error: "stt-failed" };
    }
  })();
  return { promise, stop: () => stopFn() };
}

export function listen(lang: Lang, o: ListenOptions = {}): Listener {
  const mock = mockQueue.shift();
  if (mock) {
    return {
      promise: new Promise((r) => {
        window.setTimeout(() => {
          o.onInterim?.(mock.transcript);
          r(mock);
        }, 700);
      }),
      stop: () => {},
    };
  }
  if (providers.stt === "sarvam") {
    const l = listenSarvam(lang, o);
    // if Sarvam fails, retry once with the browser engine
    const promise = l.promise.then((r) => (r.error === "stt-failed" && browserSttSupported() ? listenBrowser(lang, o).promise : r));
    return { promise, stop: l.stop };
  }
  return listenBrowser(lang, o);
}

// ---------- barge-in: stop playback when the farmer starts talking over it ----------
let bargeStream: MediaStream | null = null;
let bargeTimer: number | undefined;
let bargeCtx: AudioContext | null = null;

export function stopBargeMonitor() {
  clearInterval(bargeTimer);
  bargeStream?.getTracks().forEach((t) => t.stop());
  bargeStream = null;
  bargeCtx?.close().catch(() => {});
  bargeCtx = null;
}

export async function startBargeMonitor(onBarge: () => void) {
  stopBargeMonitor();
  try {
    bargeStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return;
  }
  bargeCtx = new AudioContext();
  const analyser = bargeCtx.createAnalyser();
  analyser.fftSize = 1024;
  bargeCtx.createMediaStreamSource(bargeStream).connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  const t0 = Date.now();
  let baseline = 0.02;
  let loudFor = 0;
  bargeTimer = window.setInterval(() => {
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (const b of buf) sum += ((b - 128) / 128) ** 2;
    const rms = Math.sqrt(sum / buf.length);
    if (Date.now() - t0 < 600) {
      baseline = Math.max(baseline, rms); // learn how much of our own voice leaks into the mic
      return;
    }
    loudFor = rms > Math.max(0.09, baseline * 2.5) ? loudFor + 1 : 0;
    if (loudFor >= 3) {
      stopBargeMonitor();
      onBarge();
    }
  }, 100);
}
