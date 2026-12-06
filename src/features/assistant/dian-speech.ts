import { IDLE_ACTS, type IdleAct } from "@/components/assistant/nara/pose";
import type { CaseRecord } from "@/features/cases/types";
import { SCAN_MODULE_LABEL } from "@/features/scan-history/labels";
import type {
  ScanSeverity,
  ScanSummary,
} from "@/features/scan-history/summarize";

/** How the dashboard looks right now, as Ringkasan computed it; drives Dian's mood. */
export type DianMood = "aman" | "waspada" | "bahaya";

const HOUR_WIB = new Intl.DateTimeFormat("en-GB", {
  hour: "numeric",
  hourCycle: "h23",
  timeZone: "Asia/Jakarta",
});

export const GREETING_OPENINGS = [
  "Selamat pagi",
  "Selamat siang",
  "Selamat sore",
  "Selamat malam",
] as const;

/** "Selamat pagi/siang/sore/malam" by the WIB clock. Four fixed texts, so each greeting's audio is made once. */
export function timeGreeting(now: Date = new Date()): string {
  const hour = Number(HOUR_WIB.format(now));
  if (hour >= 4 && hour < 11) return "Selamat pagi";
  if (hour >= 11 && hour < 15) return "Selamat siang";
  if (hour >= 15 && hour < 18) return "Selamat sore";
  return "Selamat malam";
}

/**
 * One mouth shape per syllable. Indonesian spelling is close to how it sounds, so each vowel is a syllable;
 * a diphthong (ai, au, oi, ei) keeps the shape of its first vowel.
 */
export function vowelSequence(text: string): string[] {
  // Only real diphthongs merge; "ia" in "Dian" stays two syllables (Di-an).
  return (text.toLowerCase().match(/ai|au|oi|ei|[aiueo]/g) ?? []).map(
    (group) => group[0]!,
  );
}

/** Idle acts that suit the mood: no hopping or stretching while critical cases wait. */
export function moodIdleActs(mood: DianMood | null): IdleAct[] {
  if (mood === "bahaya")
    return IDLE_ACTS.filter(
      (act) =>
        act === "look" || act === "think" || act === "tablet" || act === "scan",
    );
  if (mood === "waspada") return IDLE_ACTS.filter((act) => act !== "hop");
  return [...IDLE_ACTS];
}

export function criticalReminder(criticalCases: number): string | null {
  return criticalCases > 0
    ? `Ada ${criticalCases} kasus kritis yang menunggu.`
    : null;
}

const SEVERITY_WORD: Record<ScanSeverity, string> = {
  low: "rendah",
  medium: "sedang",
  high: "tinggi",
  critical: "kritis",
};
const STATUS_WORD: Record<string, string> = {
  open: "masih terbuka",
  investigating: "sedang diinvestigasi",
  resolved: "sudah selesai",
  false_positive: "ditandai bukan ancaman",
};

/** What Dian reads on a case page. The indicator (a URL, hash or host) is left out: spelled aloud it helps nobody. */
export function caseSpoken(
  record: Pick<
    CaseRecord,
    "code" | "title" | "severity" | "status" | "sourceModule" | "indicator"
  >,
): string {
  const status = STATUS_WORD[record.status] ?? "dalam penanganan";
  const indicator = record.indicator ? " Rincian teknisnya ada di layar." : "";
  return `Kasus ${record.code}: ${record.title}. Tingkat bahayanya ${SEVERITY_WORD[record.severity]}, ditemukan oleh pemeriksaan ${SCAN_MODULE_LABEL[record.sourceModule]}, dan statusnya ${status}.${indicator} Ada yang ingin ditanyakan?`;
}

/** What Dian reads on the scan history page: the rows on screen, newest first. */
export function historySpoken(
  rows: Pick<ScanSummary, "module" | "severity" | "title">[],
  filtered: boolean,
): string {
  if (rows.length === 0)
    return filtered
      ? "Tidak ada pemeriksaan yang cocok dengan filter ini."
      : "Belum ada pemeriksaan yang tampil di layar.";
  const dangerous = rows.filter(
    (row) => row.severity === "high" || row.severity === "critical",
  ).length;
  const latest = rows[0]!;
  const scope = filtered
    ? `Di layar ada ${rows.length} pemeriksaan sesuai filter`
    : `Di layar ada ${rows.length} pemeriksaan`;
  const danger =
    dangerous > 0
      ? `, ${dangerous} di antaranya berbahaya.`
      : ", tidak ada yang berbahaya.";
  return `${scope}${danger} Yang terbaru: ${latest.title}, dari ${SCAN_MODULE_LABEL[latest.module]}, tingkat bahaya ${SEVERITY_WORD[latest.severity]}. Ada yang ingin ditanyakan?`;
}

export interface VisemeState {
  /** Syllable whose mouth shape shows; -1 before the voice first opens. */
  index: number;
  open: boolean;
  at: number;
}
export const VISEME_START: VisemeState = { index: -1, open: false, at: 0 };
const OPENS = 0.22,
  CLOSES = 0.1,
  HOLD_MS = 180;

/**
 * The audio is not aligned to the text, so syllables follow the loudness: each time the voice opens after a dip is
 * the next syllable, and a sound held longer than a syllable moves on by itself. Two thresholds keep noise from flicking.
 */
export function visemeStep(
  state: VisemeState,
  level: number,
  now: number,
): VisemeState {
  if (state.open) {
    if (level < CLOSES) return { ...state, open: false };
    return now - state.at >= HOLD_MS
      ? { index: state.index + 1, open: true, at: now }
      : state;
  }
  return level > OPENS
    ? { index: state.index + 1, open: true, at: now }
    : state;
}

/**
 * What Dian says at once while the answer is still being made (the model takes ~1.5 s, its speech 2 to 3.5 s more).
 * Fixed texts, so their audio is saved once and plays without waiting.
 */
export const THINKING_FILLERS = ["Oke, sebentar ya.", "Hmm, saya cek dulu.", "Siap, sebentar.", "Baik, saya lihat dulu ya.", "Oke, tunggu sebentar."] as const;
export type ThinkingFiller = (typeof THINKING_FILLERS)[number];

export function pickFiller(previous: string | null, random: () => number = Math.random): ThinkingFiller {
  const options = THINKING_FILLERS.filter((filler) => filler !== previous);
  return options[Math.min(options.length - 1, Math.floor(random() * options.length))]!;
}

/** Sent as the user's request when they press "Jelaskan hasil ini"; the result itself goes in as page data. */
export const EXPLAIN_MESSAGE = "Jelaskan hasil pemeriksaan di layar ini dengan bahasa awam: apa artinya, seberapa berbahaya, dan satu langkah yang perlu dilakukan.";

interface CaseBrief { id: string; code: string; title: string; severity: ScanSeverity }

/**
 * Critical cases this browser has not seen yet. The very first look only remembers what is there: Dian should
 * announce what is new, not every case that was already open before she started watching.
 */
export function newCriticalCases<T extends CaseBrief>(seen: readonly string[] | null, cases: readonly T[]): { fresh: T[]; seen: string[] } {
  const critical = cases.filter((item) => item.severity === "critical");
  if (seen === null) return { fresh: [], seen: critical.map((item) => item.id) };
  const known = new Set(seen);
  const fresh = critical.filter((item) => !known.has(item.id));
  return { fresh, seen: [...seen, ...fresh.map((item) => item.id)].slice(-200) };
}

export const alertText = (count: number) => `Ada ${count} kasus kritis baru.`;

const DAY_WIB = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" });
export const wibDay = (now: Date = new Date()) => DAY_WIB.format(now);
/** The morning offer shows on the first visit of each WIB day. */
export const morningDue = (lastDay: string | null, now: Date = new Date()) => lastDay !== wibDay(now);

/** How Dian reacts when a scan result appears on the page. */
export function reactionFor(severity: ScanSeverity): { cue: "alert" | "think" | "happy"; note: string } {
  if (severity === "critical" || severity === "high") return { cue: "alert", note: "Hasilnya berbahaya. Mau saya jelaskan?" };
  if (severity === "medium") return { cue: "think", note: "Ada beberapa hal yang perlu diperhatikan. Mau saya jelaskan?" };
  return { cue: "happy", note: "Hasilnya aman." };
}

/** Module pages whose results are saved as scan jobs, so the newest job tells how serious the result is. */
const RESULT_MODULE: Record<string, string> = {
  "malware-scan": "malware_scan",
  "web-security": "web_security",
  "os-hardening": "os_hardening",
  phishing: "osint_phishing",
  osint: "osint_phishing",
  "data-breach": "osint_phishing",
};
export function resultModuleFor(pathname: string): string | null {
  if (pathname === "/dashboard/qr-phising") return "web_security";
  const slug = /^\/dashboard\/modules\/([^/]+)/.exec(pathname)?.[1];
  return slug ? RESULT_MODULE[slug] ?? null : null;
}

const RESULT_JOB_QUERY: Record<string, string> = {
  "malware-scan": "module=malware_scan&limit=1",
  "web-security": "queue=guardians-web-security&limit=1",
  "os-hardening": "module=os_hardening&limit=1",
  phishing: "queue=guardians-osint&limit=1",
  osint: "queue=guardians-identity&limit=1",
  "data-breach": "queue=guardians-data-breach&limit=1",
};

/** Exact `/api/modules/jobs` query string scoped to the feature currently open, so sibling queues never mix. */
export function resultJobQueryFor(pathname: string): string | null {
  if (pathname === "/dashboard/qr-phising") return "queue=guardians-qr-phishing&limit=1";
  const slug = /^\/dashboard\/modules\/([^/]+)/.exec(pathname)?.[1];
  return slug ? RESULT_JOB_QUERY[slug] ?? null : null;
}
