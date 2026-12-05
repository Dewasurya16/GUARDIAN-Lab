/** How the analyst wants Dian to behave, kept in this browser (localStorage). */
export interface DianSettings {
  /** Speaking speed; the browser keeps the pitch. */
  rate: 0.9 | 1 | 1.15 | 1.3;
  /** Short filler ("Oke, sebentar ya.") while an answer is being made. */
  fillers: boolean;
  /** "calm": no gestures, nods or idle acts; she still blinks and floats. */
  motion: "full" | "calm";
  /** Wave and show a note when a new critical case is opened. */
  proactive: boolean;
  /** Offer to read the summary on the first visit of the day. */
  morning: boolean;
  side: "right" | "left";
  /** Folded into a small button. */
  hidden: boolean;
}

export const RATES = [0.9, 1, 1.15, 1.3] as const;
export const DEFAULT_SETTINGS: DianSettings = { rate: 1, fillers: true, motion: "full", proactive: true, morning: true, side: "right", hidden: false };
export const SETTINGS_KEY = "guardians:dian-settings";

/** Each field is checked on its own, so one bad value never resets the others. */
export function parseSettings(raw: string | null): DianSettings {
  let value: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? "{}");
    if (parsed && typeof parsed === "object") value = parsed as Record<string, unknown>;
  } catch { /* keep defaults */ }
  const pick = <K extends keyof DianSettings>(key: K, ok: (v: unknown) => boolean): DianSettings[K] => (ok(value[key]) ? value[key] : DEFAULT_SETTINGS[key]) as DianSettings[K];
  const bool = (v: unknown) => typeof v === "boolean";
  return {
    rate: pick("rate", (v) => (RATES as readonly unknown[]).includes(v)),
    fillers: pick("fillers", bool),
    motion: pick("motion", (v) => v === "full" || v === "calm"),
    proactive: pick("proactive", bool),
    morning: pick("morning", bool),
    side: pick("side", (v) => v === "right" || v === "left"),
    hidden: pick("hidden", bool),
  };
}

export function loadSettings(): DianSettings {
  try { return parseSettings(localStorage.getItem(SETTINGS_KEY)); } catch { return DEFAULT_SETTINGS; }
}

export function saveSettings(settings: DianSettings): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* private mode: kept for this visit only */ }
}
