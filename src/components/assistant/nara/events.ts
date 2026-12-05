/** Lets any page ask Dian to read something aloud: she starts a voice session, says it, then listens for follow-ups. */
export const NARA_SPEAK_EVENT = "guardians:nara-speak";

export function askNaraToSay(text: string): void {
  window.dispatchEvent(new CustomEvent(NARA_SPEAK_EVENT, { detail: { text } }));
}

/** The Ringkasan page tells Dian how things stand, so her face and her greeting match the dashboard. */
export const DIAN_MOOD_EVENT = "guardians:dian-mood";
const MOOD_KEY = "guardians:dian-mood";

export interface DianMoodState {
  level: "aman" | "waspada" | "bahaya";
  criticalCases: number;
}

function isMoodState(value: unknown): value is DianMoodState {
  const state = value as Partial<DianMoodState> | null;
  return (
    !!state &&
    (state.level === "aman" ||
      state.level === "waspada" ||
      state.level === "bahaya") &&
    Number.isInteger(state.criticalCases) &&
    state.criticalCases! >= 0
  );
}

export function shareDianMood(state: DianMoodState): void {
  try {
    sessionStorage.setItem(MOOD_KEY, JSON.stringify(state));
  } catch {
    /* private mode: the event still reaches her */
  }
  window.dispatchEvent(new CustomEvent(DIAN_MOOD_EVENT, { detail: state }));
}

/** The last state Ringkasan shared in this tab, so Dian keeps her mood on other pages and after a reload. */
export function readDianMood(): DianMoodState | null {
  try {
    const parsed: unknown = JSON.parse(
      sessionStorage.getItem(MOOD_KEY) ?? "null",
    );
    return isMoodState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function moodFromEvent(event: Event): DianMoodState | null {
  const detail = (event as CustomEvent<unknown>).detail;
  return isMoodState(detail) ? detail : null;
}
