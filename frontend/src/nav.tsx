// Tiny navigation layer: no router library. Pages: / (ask), /crops, /weather, /about, /status, /officer.
import { ReactNode, useEffect, useState } from "react";
import prompts from "./i18n/prompts.json";
import { LANGS, Lang } from "./voice";

const P = prompts as any;
export const ui = (key: string, lang: Lang): string => P.ui[key]?.[lang] ?? P.ui[key]?.en ?? "";

export const REPO = "https://github.com/Manipal03/kisan-vaani";
export const AUTHOR = {
  name: "Sabhavat Manipal",
  uni: "SR University",
  github: "https://github.com/Manipal03",
  linkedin: "https://www.linkedin.com/in/manipalsabhavat/",
  x: "https://x.com/ManipalSabhavat",
  email: "manipalsabhavat@gmail.com",
};
export const WORK_URL =
  "mailto:" + AUTHOR.email + "?subject=" + encodeURIComponent("Kisan Vaani: let's work together") +
  "&body=" + encodeURIComponent("Hi Manipal,\n\nI saw Kisan Vaani and would like to talk about:\n\n");

export const PILOT_URL =
  REPO + "/issues/new?title=" + encodeURIComponent("Pilot request: Kisan Vaani") +
  "&body=" + encodeURIComponent("Organisation (FPO / KVK / department):\nDistrict and state:\nCrops and languages:\nApprox. number of farmers:\nWhat you would like to try:\n");

export function navigate(to: string) {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new Event("kv-nav"));
  window.scrollTo(0, 0);
}

export function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener("popstate", on);
    window.addEventListener("kv-nav", on);
    return () => { window.removeEventListener("popstate", on); window.removeEventListener("kv-nav", on); };
  }, []);
  return path;
}

export function Link({ to, children, className = "" }: { to: string; children: ReactNode; className?: string }) {
  return (
    <a href={to} className={className} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      navigate(to);
    }}>{children}</a>
  );
}

/** Language is shared between pages through localStorage. */
export function useLang(): [Lang, (l: Lang) => void] {
  const read = (): Lang => {
    try { const v = localStorage.getItem("kv-lang") as Lang; return v && v in LANGS ? v : "te"; } catch { return "te"; }
  };
  const [lang, set] = useState<Lang>(read);
  useEffect(() => {
    const on = () => set(read());
    window.addEventListener("kv-lang", on);
    return () => window.removeEventListener("kv-lang", on);
  }, []);
  const change = (l: Lang) => {
    try { localStorage.setItem("kv-lang", l); } catch { /* ignore */ }
    set(l);
    window.dispatchEvent(new Event("kv-lang"));
  };
  return [lang, change];
}

const TABS: [string, string, string][] = [
  ["/", "🎤", "nav_ask"], ["/chat", "💬", "nav_chat"], ["/crops", "📚", "nav_crops"], ["/weather", "🌦", "nav_weather"], ["/about", "ℹ️", "nav_about"], ["/status", "⚙️", "nav_status"],
];

export function BottomNav({ lang }: { lang: Lang }) {
  const path = usePath();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-green-200 bg-white/95 backdrop-blur" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="mx-auto grid max-w-md grid-cols-6">
        {TABS.map(([to, icon, key]) => {
          const active = to === "/" ? path === "/" : path.startsWith(to);
          return (
            <Link key={to} to={to} className={`flex flex-col items-center gap-0.5 py-2 text-[10px] font-bold ${active ? "text-green-800" : "text-slate-500"}`}>
              <span className={`flex h-8 w-10 items-center justify-center rounded-full text-xl ${active ? "bg-green-100" : ""}`}>{icon}</span>
              {ui(key, lang)}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function LangSwitch({ lang, onChange }: { lang: Lang; onChange: (l: Lang) => void }) {
  return (
    <div className="grid grid-cols-4 gap-1 rounded-2xl bg-white p-1 shadow ring-1 ring-green-200">
      {(Object.keys(LANGS) as Lang[]).map((l) => (
        <button key={l} onClick={() => onChange(l)}
          className={`min-h-[44px] rounded-xl text-base font-extrabold ${lang === l ? "bg-green-800 text-white shadow" : "text-green-900 active:bg-green-100"}`}>{LANGS[l].name}</button>
      ))}
    </div>
  );
}

/** Frame for the secondary pages: brand header, content, bottom navigation. */
export function Page({ title, subtitle, lang, children, wide = false }: { title: string; subtitle?: string; lang: Lang; children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-full pb-24">
      <header className="bg-gradient-to-r from-green-900 to-emerald-700 px-4 py-4 text-white shadow-lg">
        <div className={`mx-auto flex items-center gap-3 ${wide ? "max-w-5xl" : "max-w-md"}`}>
          <Link to="/" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-2xl shadow">🌾</Link>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold leading-tight">{title}</h1>
            {subtitle && <p className="truncate text-sm text-green-100">{subtitle}</p>}
          </div>
        </div>
      </header>
      <main className={`mx-auto flex flex-col gap-4 px-3 pt-4 ${wide ? "max-w-5xl" : "max-w-md"}`}>{children}</main>
      <BottomNav lang={lang} />
    </div>
  );
}

export const CROP_EMOJI: Record<string, string> = {
  tomato: "🍅", chilli: "🌶️", paddy: "🌾", cotton: "☁️", maize: "🌽", groundnut: "🥜", pulses: "🫘", brinjal: "🍆", okra: "🌿",
  onion: "🧅", potato: "🥔", banana: "🍌", sugarcane: "🎋", wheat: "🌾", mango: "🥭", turmeric: "🟡", coconut: "🥥", cucumber: "🥒", any: "🌐",
};
