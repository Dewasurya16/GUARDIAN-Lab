import { parseJustification, type IdentityJustification } from "@/features/identity-osint/justification";
import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";

/** Parsed Telegram identity input: one primary target plus optional extra email/phone. */
export interface IdentityInput { target: string; kind: "username" | "email" | "phone"; email?: string; phone?: string }
/** A search the chat may run: the input plus its case reference and purpose. */
export interface TelegramIdentityRequest extends IdentityInput { justification: IdentityJustification }

/** "Kasus: SPRIN/012/XII/2026" and "Tujuan: ..." lines, in any case and spacing. */
const BASIS_LINE = /^\s*(kasus|tujuan)\s*:\s*(.*)$/i;
const BASIS_MISSING = "Tambahkan dasar pencarian: baris Kasus: (nomor kasus atau surat tugas) dan baris Tujuan: (untuk apa data ini dicari).";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s().-]+$/;
const USERNAME = /^[\p{L}\p{N}_.-]{2,100}$/u;
const digits = (v: string) => v.replace(/\D/g, "").length;

/**
 * "johndoe", "johndoe, john@mail.com", "johndoe\n+62 812 3456 7890". Commas, semicolons and new
 * lines always separate; spaces separate too unless the piece is a phone number written with spaces.
 * The "Kasus:" and "Tujuan:" lines are read first; both are required.
 */
export function parseIdentityInput(raw: string): { ok: true; input: TelegramIdentityRequest } | { ok: false; error: string } {
  const basis: { caseRef?: string; purpose?: string } = {};
  const rest: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const match = BASIS_LINE.exec(line);
    if (!match) rest.push(line);
    else basis[match[1]!.toLowerCase() === "kasus" ? "caseRef" : "purpose"] = match[2];
  }
  const identity = parseTargets(rest.join("\n"));
  if (!identity.ok) return identity;
  if (basis.caseRef === undefined || basis.purpose === undefined) return { ok: false, error: BASIS_MISSING };
  const justification = parseJustification(basis);
  if (!justification.ok) return { ok: false, error: justification.message };
  return { ok: true, input: { ...identity.input, justification: justification.value } };
}

function parseTargets(raw: string): { ok: true; input: IdentityInput } | { ok: false; error: string } {
  const tokens = raw.split(/[\n,;|]+/).map(t => t.trim()).filter(Boolean)
    .flatMap(t => PHONE.test(t) ? [t] : t.split(/\s+/)).filter(Boolean);
  if (!tokens.length) return { ok: false, error: "Kirim minimal satu username, email, atau nomor telepon." };
  if (tokens.length > 3) return { ok: false, error: "Maksimal tiga input: satu username, satu email, dan satu nomor telepon." };
  const found: { username?: string; email?: string; phone?: string } = {};
  for (const token of tokens) {
    const kind = EMAIL.test(token) ? "email" : PHONE.test(token) && digits(token) >= 7 ? "phone" : "username";
    const value = kind === "username" ? token.replace(/^@/, "") : token;
    if (found[kind]) return { ok: false, error: `Hanya satu ${kind === "username" ? "username" : kind === "email" ? "email" : "nomor telepon"} per analisis.` };
    if (kind === "phone" && digits(value) > 15) return { ok: false, error: "Nomor telepon harus 7–15 digit, misalnya +6281234567890." };
    if (kind === "username" && (!USERNAME.test(value) || value.startsWith("-"))) return { ok: false, error: `"${value.slice(0, 40)}" bukan username, email, atau nomor yang valid. Username 2–100 karakter: huruf, angka, titik, garis bawah, tanda hubung.` };
    found[kind] = value;
  }
  if (found.username) return { ok: true, input: { target: found.username, kind: "username", email: found.email, phone: found.phone } };
  if (found.email) return { ok: true, input: { target: found.email, kind: "email", phone: found.phone } };
  return { ok: true, input: { target: found.phone!, kind: "phone" } };
}

const kindLabel: Record<IdentityNode["kind"], string> = { target: "Target", profile: "Akun", social: "Tautan", email: "Email", domain: "Domain", phone_info: "Nomor", report: "Laporan", username: "Username", platform: "Platform terdaftar", place: "Lokasi bisnis (Google Maps)" };

/** Plain-text summary (no Markdown parsing) under Telegram's 4096 character limit. */
export function formatIdentitySummary(report: IdentityReport, input: IdentityInput): string {
  const profiles = report.nodes.filter(n => n.kind === "profile");
  const emails = report.nodes.filter(n => n.kind === "email").length + (report.kind === "email" ? 1 : 0);
  const phones = report.nodes.filter(n => n.kind === "phone_info" && n.evidence !== "metadata").length + (report.kind === "phone" ? 1 : 0);
  const usernames = report.nodes.filter(n => n.kind === "username").length;
  const trust = report.trust;
  const lines = ["Hasil OSINT Akun Media Sosial, Email, Nomor Telepon",
    ...(report.justification ? [`Kasus: ${report.justification.caseRef} · Tujuan: ${report.justification.purpose}`] : []),
    `Input: ${[`${input.kind === "username" ? "username" : input.kind === "email" ? "email" : "nomor"} ${report.target}`, input.email ? `email ${input.email}` : "", input.phone ? `nomor ${input.phone}` : ""].filter(Boolean).join(" · ")}`,
    "",
    `Verifikasi: ${trust ? `${trust.label}${trust.score !== null ? ` (skor ${trust.score}/100)` : ""}` : "belum dapat dinilai"}`,
    `Graph: ${profiles.length} akun · ${emails} email · ${phones} nomor · ${usernames} username lain · ${report.edges.length} hubungan`];
  if (report.combined?.inputs.length) {
    lines.push("", "Keterkaitan input gabungan:");
    for (const i of report.combined.inputs) lines.push(`- ${i.kind === "email" ? "Email" : "Nomor"} ${i.value}: ${report.combined.corroborated.includes(i.nodeId) ? "terhubung ke target melalui bukti sumber" : "belum ada bukti sumber yang menghubungkan ke target"}`);
  }
  const platforms = report.nodes.filter(n => n.kind === "platform");
  if (platforms.length) {
    lines.push("", "Platform tempat email/nomor terdaftar:");
    for (const p of platforms.slice(0, 15)) {
      const from = report.edges.filter(e => e.to === p.id).map(e => report.nodes.find(n => n.id === e.from)).filter((n): n is IdentityNode => !!n);
      const contacts = from.filter(n => n.kind !== "profile").map(n => n.label);
      const accounts = from.filter(n => n.kind === "profile").length;
      lines.push(`- ${p.label}: ${contacts.join(", ") || "-"}${accounts ? ` · ${accounts} akun hasil pencarian di platform ini` : ""}`);
    }
  }
  if (trust?.reasons.length) { lines.push("", "Alasan utama:"); for (const r of trust.reasons.slice(0, 4)) lines.push(`- ${r}`); }
  if (report.abuse) lines.push("", `Laporan penyalahgunaan: ${report.abuse.hits.length} temuan dari ${report.abuse.checked} subjek yang diperiksa.`);
  if (profiles.length) {
    lines.push("", `Akun ditemukan${profiles.length > 10 ? " (10 teratas)" : ""}:`);
    for (const p of profiles.slice(0, 10)) lines.push(`- ${p.label}${p.botAssessment?.score != null ? ` · otomatisasi ${p.botAssessment.score}/100` : ""}${p.url ? `\n  ${p.url}` : ""}`);
  } else lines.push("", "Belum ada profil publik yang ditemukan. Ini tidak berarti akun tidak ada.");
  const limited = report.sources.filter(s => s.status !== "ok" && s.status !== "empty").map(s => s.name);
  if (limited.length) lines.push("", `Sumber terbatas/tidak tersedia: ${[...new Set(limited)].slice(0, 6).join(", ")}.`);
  lines.push("", "Graph lengkap terlampir sebagai file HTML (buka di browser). Kecocokan adalah kandidat, bukan bukti identitas; verifikasi analis tetap diperlukan.");
  const text = lines.join("\n");
  return text.length > 4000 ? `${text.slice(0, 3990)}…` : text;
}

const escapeHtml = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const nodeColor: Record<IdentityNode["kind"], string> = { target: "#5eead4", profile: "#38bdf8", social: "#94a3b8", email: "#fbbf24", domain: "#a78bfa", phone_info: "#f472b6", report: "#f87171", username: "#34d399", platform: "#fb923c", place: "#4ade80" };
const edgeColor = { input: "#64748b", candidate: "#38bdf8", published: "#5eead4", metadata: "#475569" } as const;
const MAX_NODES = 120;

/** Static, script-free HTML file with a radial SVG graph (target in the centre, rings by hop distance). */
export function renderIdentityGraphHtml(report: IdentityReport): string {
  const level = new Map<string, number>([["target", 0]]);
  const queue = ["target"];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of report.edges) {
      const next = e.from === id ? e.to : e.to === id ? e.from : null;
      if (next && !level.has(next)) { level.set(next, level.get(id)! + 1); queue.push(next); }
    }
  }
  const nodes = report.nodes.filter(n => level.has(n.id)).sort((a, b) => level.get(a.id)! - level.get(b.id)!).slice(0, MAX_NODES);
  const rings = new Map<number, IdentityNode[]>();
  for (const n of nodes) rings.set(level.get(n.id)!, [...(rings.get(level.get(n.id)!) ?? []), n]);
  const ringGap = 170, size = Math.max(700, (Math.max(...rings.keys()) * ringGap + 140) * 2), c = size / 2;
  const pos = new Map<string, { x: number; y: number }>();
  for (const [depth, members] of rings) members.forEach((n, i) => {
    const angle = (2 * Math.PI * i) / members.length + depth * 0.4;
    pos.set(n.id, depth === 0 ? { x: c, y: c } : { x: c + depth * ringGap * Math.cos(angle), y: c + depth * ringGap * Math.sin(angle) });
  });
  const edges = report.edges.filter(e => pos.has(e.from) && pos.has(e.to)).map(e => {
    const a = pos.get(e.from)!, b = pos.get(e.to)!;
    return `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${edgeColor[e.evidence]}" stroke-width="1.4"${e.evidence === "input" ? ' stroke-dasharray="6 5"' : ""}><title>${escapeHtml(e.label)}</title></line>`;
  }).join("");
  const circles = nodes.map(n => {
    const p = pos.get(n.id)!, label = n.label.length > 30 ? `${n.label.slice(0, 29)}…` : n.label;
    return `<g transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})"><circle r="${n.kind === "target" ? 16 : 10}" fill="#0b1220" stroke="${nodeColor[n.kind]}" stroke-width="2.5"><title>${escapeHtml(`${kindLabel[n.kind]}: ${n.label}\n${n.detail}`)}</title></circle><text y="26" text-anchor="middle">${escapeHtml(label)}</text></g>`;
  }).join("");
  const legend = (Object.keys(kindLabel) as IdentityNode["kind"][]).map(k => `<span><i style="border-color:${nodeColor[k]}"></i>${kindLabel[k]}</span>`).join("");
  const rows = nodes.map(n => `<tr><td>${kindLabel[n.kind]}</td><td>${escapeHtml(n.label)}</td><td>${escapeHtml(n.source)}</td><td>${n.url ? escapeHtml(n.url) : ""}</td></tr>`).join("");
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Graph OSINT identitas</title><style>body{margin:0;padding:16px;background:#060b16;color:#e2e8f0;font:14px system-ui,sans-serif}svg{width:100%;height:auto;max-width:${size}px;display:block;margin:auto;background:#0b1220;border-radius:12px}text{fill:#cbd5e1;font-size:11px}.legend{display:flex;flex-wrap:wrap;gap:12px;margin:12px 0}.legend i{display:inline-block;width:10px;height:10px;border:2px solid;border-radius:50%;margin-right:4px}table{width:100%;border-collapse:collapse;margin-top:16px;font-size:12px}td{border-top:1px solid #1e293b;padding:6px;word-break:break-all;vertical-align:top}p{color:#94a3b8;font-size:12px}</style></head><body>
<h1 style="font-size:18px">Graph OSINT: ${escapeHtml(report.target)}</h1>
<p>Diperiksa ${escapeHtml(new Date(report.checkedAt).toLocaleString("id-ID"))}. ${nodes.length} node${report.nodes.length > nodes.length ? ` (dari ${report.nodes.length}; dipotong)` : ""}, cincin = jarak dari target. Garis putus-putus = input yang dicari bersama oleh analis (bukan bukti keterkaitan). Arahkan kursor ke node/garis untuk detail.</p>
<div class="legend">${legend}</div>
<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="Graph hubungan target, akun, email dan nomor">${edges}${circles}</svg>
<table><tbody>${rows}</tbody></table>
<p>Tautan pada tabel ditampilkan sebagai teks dan tidak dibuka otomatis. Kecocokan adalah kandidat, bukan bukti identitas.</p></body></html>`;
}
