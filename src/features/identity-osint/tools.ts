import type { IdentityKind } from "./types";

/**
 * The tools an identity search can run, shared by the form (picker, estimate) and the server (gating).
 * Client-safe: no server imports. Server kill switches still apply inside each stage; a selection only narrows.
 */
export const IDENTITY_TOOL_IDS = [
  "maigret", "sherlock", "user_scanner", "contact_lookup", "holehe", "ignorant", "profile_check", "pivot",
  "instagram_x", "instagram_bot", "google_maps",
  "loc_tiktok", "loc_youtube", "loc_linkedin", "loc_email_linkedin", "loc_whatsapp", "loc_telegram",
  "ai",
] as const;
export type IdentityToolId = (typeof IDENTITY_TOOL_IDS)[number];
export type IdentityToolPreset = "fast" | "standard" | "full" | "custom";

export interface IdentityToolInfo {
  id: IdentityToolId;
  label: string;
  group: "username" | "contact" | "profile" | "paid" | "ai";
  /** Inputs that make the tool run in the lookup stage; later stages work on whatever the graph holds. */
  inputs: readonly IdentityKind[];
  /** Pipeline stage; account-based Apify actors run in the pivot stage, alongside the pivot. */
  stage: "lookup" | "profile" | "pivot" | "final" | "ai";
  /** Typical duration (not the timeout). */
  seconds: number;
  secondsByInput?: Partial<Record<IdentityKind, number>>;
  paid: boolean;
  note: string;
}

const ALL: readonly IdentityKind[] = ["username", "email", "phone"];

export const IDENTITY_TOOLS: readonly IdentityToolInfo[] = [
  { id: "maigret", label: "Maigret", group: "username", inputs: ["username"], stage: "lookup", seconds: 35, paid: false, note: "100 situs teratas" },
  { id: "sherlock", label: "Sherlock", group: "username", inputs: ["username"], stage: "lookup", seconds: 35, paid: false, note: "100 situs, paralel dengan Maigret" },
  { id: "user_scanner", label: "user-scanner", group: "username", inputs: ["username", "email"], stage: "lookup", seconds: 85, secondsByInput: { username: 85, email: 50 }, paid: false, note: "±1.200 situs (username), ±190 situs (email); rating lintas platform" },
  { id: "contact_lookup", label: "Gravatar, GitHub & DNS MX", group: "contact", inputs: ["email"], stage: "lookup", seconds: 5, paid: false, note: "Akun yang ditautkan ke email dan record MX domain" },
  { id: "holehe", label: "Registrasi email (holehe)", group: "contact", inputs: ["email"], stage: "lookup", seconds: 40, paid: false, note: "±45 situs non-sensitif" },
  { id: "ignorant", label: "Registrasi nomor (ignorant)", group: "contact", inputs: ["phone"], stage: "lookup", seconds: 30, paid: false, note: "Instagram, Snapchat, Amazon" },
  { id: "profile_check", label: "Cek halaman profil & aktivitas", group: "profile", inputs: ["username"], stage: "profile", seconds: 15, paid: false, note: "Menyaring halaman kosong; membaca kontak publik (GitHub, Mastodon, halaman profil)" },
  { id: "pivot", label: "Perluasan kontak (pivot)", group: "profile", inputs: ALL, stage: "pivot", seconds: 10, paid: false, note: "Menelusuri email/nomor yang dipublikasikan akun, 2 tingkat" },
  { id: "instagram_x", label: "Profil Instagram & X", group: "paid", inputs: ["username"], stage: "profile", seconds: 55, paid: true, note: "Apify Instagram dan TwitterAPI.io: metrik aktivitas, bio, kontak bisnis" },
  { id: "instagram_bot", label: "Deteksi bot Instagram", group: "paid", inputs: ALL, stage: "pivot", seconds: 45, paid: true, note: "Apify instagram-bot-detector, maks. 5 akun" },
  { id: "google_maps", label: "Listing bisnis Google Maps", group: "paid", inputs: ALL, stage: "final", seconds: 20, paid: true, note: "Nomor dan domain email perusahaan" },
  { id: "loc_tiktok", label: "Lokasi TikTok", group: "paid", inputs: ALL, stage: "pivot", seconds: 60, paid: true, note: "Region akun dan geotag video, maks. 3 akun" },
  { id: "loc_youtube", label: "Lokasi YouTube", group: "paid", inputs: ALL, stage: "pivot", seconds: 30, paid: true, note: "Negara di About channel, maks. 3 channel" },
  { id: "loc_linkedin", label: "Lokasi LinkedIn", group: "paid", inputs: ALL, stage: "pivot", seconds: 30, paid: true, note: "Lokasi profil, maks. 3 profil" },
  { id: "loc_email_linkedin", label: "Email → LinkedIn", group: "paid", inputs: ALL, stage: "final", seconds: 30, paid: true, note: "Profil LinkedIn yang cocok persis dengan email" },
  { id: "loc_whatsapp", label: "WhatsApp", group: "paid", inputs: ALL, stage: "final", seconds: 30, paid: true, note: "Registrasi dan profil bisnis nomor (kandidat)" },
  { id: "loc_telegram", label: "Telegram", group: "paid", inputs: ALL, stage: "final", seconds: 60, paid: true, note: "Registrasi dan @username nomor (kandidat)" },
  { id: "ai", label: "Penjelasan AI", group: "ai", inputs: ALL, stage: "ai", seconds: 20, paid: false, note: "Ringkasan bukti publik (Groq/Ollama)" },
];

export const ALWAYS_ON_TOOLS: readonly { label: string; note: string }[] = [
  { label: "Metadata nomor", note: "Negara dan jenis nomor, dihitung offline" },
  { label: "Laporan penyalahgunaan", note: "StopForumSpam, URLhaus/ThreatFox, domain sekali pakai (≤8 dtk)" },
];

const FAST: readonly IdentityToolId[] = ["maigret", "sherlock", "contact_lookup", "profile_check", "pivot"];
export const TOOL_PRESETS: Readonly<Record<"fast" | "standard" | "full", readonly IdentityToolId[]>> = {
  fast: FAST,
  standard: IDENTITY_TOOL_IDS.filter(id => FAST.includes(id) || ["user_scanner", "holehe", "ignorant", "ai"].includes(id)),
  full: IDENTITY_TOOL_IDS,
};

export const USERNAME_SEARCH_TOOLS: readonly IdentityToolId[] = ["maigret", "sherlock", "user_scanner"];

const PRESET_NAMES: Record<IdentityToolPreset, string> = { fast: "Cepat", standard: "Standar", full: "Lengkap", custom: "Kustom" };
const ordered = (selected: Iterable<IdentityToolId>) => { const set = new Set(selected); return IDENTITY_TOOL_IDS.filter(id => set.has(id)); };

export function presetOf(selected: Iterable<IdentityToolId>): IdentityToolPreset {
  const key = ordered(selected).join(",");
  for (const name of ["fast", "standard", "full"] as const) if (TOOL_PRESETS[name].join(",") === key) return name;
  return "custom";
}

/** The tools a request without `tools` runs: what the three booleans selected before the picker existed. */
export function legacyTools(flags: { includeAi: boolean; includeSocialProviders?: boolean; includeRegistrations: boolean }): IdentityToolId[] {
  const paid = flags.includeSocialProviders ?? flags.includeAi;
  return IDENTITY_TOOL_IDS.filter(id => {
    if (FAST.includes(id)) return true;
    if (id === "ai") return flags.includeAi;
    if (["user_scanner", "holehe", "ignorant"].includes(id)) return flags.includeRegistrations;
    return paid;
  });
}

/** Sum over stages of the slowest selected tool in each stage (stages run one after another). */
export function estimateSeconds(selected: Iterable<IdentityToolId>, inputs: { username: boolean; email: boolean; phone: boolean }): number {
  const set = new Set(selected);
  const given = (["username", "email", "phone"] as const).filter(kind => inputs[kind]);
  const stage = { lookup: 0, profile: 0, pivot: 0, final: 5, ai: 0 };
  for (const tool of IDENTITY_TOOLS) {
    if (!set.has(tool.id)) continue;
    let seconds = tool.seconds;
    if (tool.stage === "lookup") {
      const applicable = given.filter(kind => tool.inputs.includes(kind));
      if (!applicable.length) continue;
      if (tool.secondsByInput) seconds = Math.max(...applicable.map(kind => tool.secondsByInput![kind] ?? tool.seconds));
    }
    if (tool.stage === "profile" && !inputs.username) continue;
    stage[tool.stage] = Math.max(stage[tool.stage], seconds);
  }
  // The pivot waits for the email footprint scans it starts on the contacts it finds.
  if (set.has("pivot")) stage.pivot = Math.max(stage.pivot, set.has("user_scanner") ? 50 : 0, set.has("holehe") ? 40 : 0);
  return stage.lookup + stage.profile + stage.pivot + stage.final + stage.ai;
}

export function formatEstimate(seconds: number): string {
  if (seconds < 90) return `±${Math.round(seconds / 5) * 5} dtk`;
  return `±${String(Math.round(seconds / 30) / 2).replace(".", ",")} mnt`;
}

const LABELS = new Map(IDENTITY_TOOLS.map(tool => [tool.id, tool.label]));

export function toolSelectionText(selection: { selected: IdentityToolId[]; preset: IdentityToolPreset }): string {
  const chosen = ordered(selection.selected);
  const skipped = IDENTITY_TOOL_IDS.filter(id => !chosen.includes(id));
  const names = (ids: readonly IdentityToolId[]) => ids.map(id => LABELS.get(id) ?? id).join(", ");
  return `Preset ${PRESET_NAMES[selection.preset] ?? PRESET_NAMES.custom} · dipilih: ${chosen.length ? names(chosen) : "—"}${skipped.length ? ` · tidak dipilih: ${names(skipped)}` : ""}`;
}
