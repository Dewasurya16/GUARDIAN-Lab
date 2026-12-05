/**
 * Which pose Dian (the chibi character) shows. The voice session decides: listening, thinking and talking have
 * their own poses, and the last command adds a short gesture (pointing at a page it opened, typing into a field…).
 */
export const NARA_POSES = ["idle", "greet", "listen", "think", "talk", "point", "type", "scan", "ask", "happy", "sorry", "bye", "alert"] as const;
export type NaraPose = (typeof NARA_POSES)[number];
/** A short gesture after a command; it ends by itself after NARA_CUE_MS or when Dian starts listening again. */
export type NaraCue = Extract<NaraPose, "greet" | "point" | "type" | "scan" | "happy" | "sorry" | "bye" | "alert" | "think">;
export const NARA_CUE_MS = 3500;

export type VoiceStatus = "off" | "starting" | "listening" | "thinking" | "speaking";

const OFF_CUES = new Set<NaraCue>(["bye", "sorry", "alert", "happy", "think", "greet"]);

export function poseFor(s: { status: VoiceStatus; dictating: boolean; pending: boolean; cue: NaraCue | null }): NaraPose {
  // Off: farewells and reactions (to a result, a new critical case, the morning offer) show; command gestures do not.
  if (s.status === "off") return s.cue && OFF_CUES.has(s.cue) ? s.cue : "idle";
  if (s.pending && s.status !== "thinking") return "ask"; // waiting for "ya" or "batal", also while the mic reopens
  if (s.status === "listening") return s.dictating ? "type" : "listen";
  if (s.cue) return s.cue;
  if (s.status === "thinking") return "think";
  if (s.status === "speaking") return "talk";
  return "idle";
}

/** The parts of an assistant reply that decide the gesture. */
export interface ReplyCueInput {
  reply?: string; end?: boolean; flagged?: boolean;
  action?: { type: string } | null; press?: unknown; focus?: unknown; run?: unknown;
  pageFill?: { fields: unknown[] } | null; results?: unknown[];
  memory?: { saved: unknown[] }; tool?: { status: string } | null;
}

export function cueForReply(r: ReplyCueInput): NaraCue | null {
  if (r.end) return "bye";
  if (r.flagged || r.tool?.status === "error" || r.tool?.status === "denied" || /^maaf\b/i.test(r.reply ?? "")) return "sorry";
  if (r.tool?.status === "job") return "scan";
  if (r.run) return null; // the pending confirmation shows "ask"
  if (r.pageFill?.fields.length || r.focus || r.action?.type === "fill") return "type";
  if (r.action || r.press || r.results?.length) return "point";
  if (r.memory?.saved.length || r.tool?.status === "ok") return "happy";
  return null;
}

/** Small things Dian does on her own while idle, so she never loops one motion. */
export const IDLE_ACTS = ["wave", "hop", "look", "think", "tablet", "scan", "stretch"] as const;
export type IdleAct = (typeof IDLE_ACTS)[number];
/** The pose each act borrows, and how long it lasts. */
export const IDLE_ACT_POSE: Record<IdleAct, { pose: NaraPose; ms: number }> = {
  wave: { pose: "greet", ms: 2200 },
  hop: { pose: "happy", ms: 1300 },
  look: { pose: "idle", ms: 2600 },
  think: { pose: "think", ms: 2600 },
  tablet: { pose: "type", ms: 2600 },
  scan: { pose: "scan", ms: 2600 },
  stretch: { pose: "happy", ms: 1800 },
};

/** A random act, never the same one twice in a row. */
export function nextIdleAct(previous: IdleAct | null, random: () => number = Math.random, allowed: readonly IdleAct[] = IDLE_ACTS): IdleAct {
  const pool = allowed.length > 0 ? allowed : IDLE_ACTS;
  const options = pool.length > 1 ? pool.filter((act) => act !== previous) : [...pool];
  return options[Math.min(options.length - 1, Math.floor(random() * options.length))]!;
}

/** Quiet time between acts: 6 to 12 seconds, so the acts feel spontaneous rather than on a beat. */
export const idleGapMs = (random: () => number = Math.random) => 6000 + Math.floor(random() * 6000);

/**
 * While she talks she moves between gestures, like a person explaining: open hands, one hand out, a raised finger,
 * a hand on her chest. Each is held for a moment (talkGestureMs) and never repeats back to back.
 */
export const TALK_GESTURES = ["explain", "open", "right", "finger", "chest", "rest"] as const;
export type TalkGesture = (typeof TALK_GESTURES)[number];

export function nextTalkGesture(previous: TalkGesture | null, random: () => number = Math.random): TalkGesture {
  const options = TALK_GESTURES.filter((gesture) => gesture !== previous);
  return options[Math.min(options.length - 1, Math.floor(random() * options.length))]!;
}

export const talkGestureMs = (random: () => number = Math.random) => 1400 + Math.floor(random() * 1400);
