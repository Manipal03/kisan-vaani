// Thin fetch wrapper. A dev toggle can simulate "no network", and every network
// failure becomes a NetworkError so the app can queue the request offline.

export class NetworkError extends Error {}

export const net = { simulateOffline: false };

export function isOnline() {
  return !net.simulateOffline && navigator.onLine;
}

export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  if (!isOnline()) throw new NetworkError("offline");
  try {
    return await fetch(url, init);
  } catch {
    throw new NetworkError("fetch failed");
  }
}

export async function getJson<T>(url: string): Promise<T> {
  const res = await apiFetch(url);
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await apiFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

export async function postForm<T>(url: string, form: FormData): Promise<T> {
  const res = await apiFetch(url, { method: "POST", body: form });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

export interface Health {
  status: string;
  stt: "browser" | "sarvam";
  tts: "browser" | "sarvam";
  understanding: "rules" | "rules+gemini" | "rules+claude";
  weather: string;
  llm: "none" | "gemini" | "claude";
  keys: { sarvam: boolean; gemini: boolean; anthropic: boolean };
  kb: string;
  models?: { stt: string; tts: string; llm: string };
  kb_entries: number;
}
