/**
 * Which pose Nara (the chibi character) shows. The voice session decides: listening, thinking and talking have
 * their own poses, and the last command adds a short gesture (pointing at a page it opened, typing into a field…).
 */
export const NARA_POSES = ["idle", "greet", "listen", "think", "talk", "point", "type", "scan", "ask", "happy", "sorry", "bye"] as const;
export type NaraPose = (typeof NARA_POSES)[number];
/** A short gesture after a command; it ends by itself after NARA_CUE_MS or when Nara starts listening again. */
export type NaraCue = Extract<NaraPose, "greet" | "point" | "type" | "scan" | "happy" | "sorry" | "bye">;
export const NARA_CUE_MS = 3500;

export type VoiceStatus = "off" | "starting" | "listening" | "thinking" | "speaking";

export function poseFor(s: { status: VoiceStatus; dictating: boolean; pending: boolean; cue: NaraCue | null }): NaraPose {
  if (s.status === "off") return s.cue === "bye" || s.cue === "sorry" ? s.cue : "idle";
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
