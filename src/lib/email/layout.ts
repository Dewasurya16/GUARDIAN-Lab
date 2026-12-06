const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** "andi.pratama@domain.go.id" -> "a***@domain.go.id", for UI confirmations that should not echo full addresses. */
export function maskEmail(address: string): string {
  const at = address.lastIndexOf("@");
  if (at <= 0) return "***";
  return `${address[0]}***${address.slice(at)}`;
}

export type EmailTone = "danger" | "warn" | "safe" | "info";

export interface EmailBlock {
  /** Plain text; escaped when rendered. */
  text: string;
  tone?: "normal" | "muted" | "strong";
}

export interface EmailFact {
  label: string;
  value: string;
}

export interface EmailLayoutInput {
  /** Small uppercase line above the heading, e.g. "Notifikasi Kasus". */
  eyebrow?: string;
  heading: string;
  /** Inbox preview text; hidden in the body. Defaults to the first block. */
  preheader?: string;
  badge?: { text: string; tone: EmailTone };
  blocks: EmailBlock[];
  /** Key and value rows under the text, e.g. case code and severity. */
  facts?: EmailFact[];
  action?: { label: string; url: string };
  footer?: string;
  /**
   * Public base URL of the app. When set, the header shows the logo PNG served from
   * `/brand/guardians-mark-email.png`; without it the header falls back to the text wordmark.
   */
  appUrl?: string;
}

export interface RenderedEmail {
  html: string;
  text: string;
}

const DEFAULT_FOOTER = "Email ini dikirim otomatis oleh GUARDIANS SOC. Jangan teruskan ke pihak di luar tim.";
const NO_REPLY = "Kotak masuk ini tidak dipantau, jadi balasan tidak akan terbaca.";
const LOGO_PATH = "/brand/guardians-mark-email.png";

// DESIGN.md tokens. Mail clients ignore CSS variables, so the hex values are written out.
const NIGHT = "#0F1211";
const INK = "#161817";
const INK_RAISED = "#1F2321";
const ON_DARK = "#F3F1EC";
const ON_DARK_MUTED = "#B9B3A8";
const STONE = "#5F6662";
const HAIRLINE = "#E0E3DF";
const CANVAS = "#F5F6F4";
const SURFACE = "#FFFFFF";
const FOREST = "#1E4635";
const TERRACOTTA = "#B24F3F";
const TERRACOTTA_SOFT = "#E8A397";

const TONE_COLORS: Record<EmailTone, { fg: string; bg: string; border: string; dot: string }> = {
  danger: { fg: "#FFD9D2", bg: "#4A1F19", border: "#7A3328", dot: "#F0705C" },
  warn: { fg: "#F7E2B8", bg: "#3D2F14", border: "#6B5220", dot: "#E2A93B" },
  safe: { fg: "#CDE8D3", bg: "#1C3324", border: "#2F5A3D", dot: "#5CC27E" },
  info: { fg: "#E4DED3", bg: "#2A2723", border: "#4A443D", dot: "#B9B3A8" },
};

const BLOCK_STYLE: Record<NonNullable<EmailBlock["tone"]>, string> = {
  normal: `color:${INK};font-size:15px;`,
  muted: `color:${STONE};font-size:13px;`,
  strong: `color:${INK};font-size:16px;font-weight:600;`,
};

const FONT = "'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const MONO = "'SFMono-Regular',Consolas,'Liberation Mono',monospace";

function paragraph(block: EmailBlock): string {
  const lines = escapeHtml(block.text).replace(/\r?\n/g, "<br>");
  return `<p style="margin:0 0 14px;line-height:1.65;${BLOCK_STYLE[block.tone ?? "normal"]}">${lines}</p>`;
}

function factsTable(facts: EmailFact[]): string {
  const rows = facts
    .map(
      (fact, index) => `<tr>
<td style="padding:11px 16px;${index > 0 ? `border-top:1px solid ${HAIRLINE};` : ""}color:${STONE};font-family:${MONO};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;width:40%;vertical-align:top;">${escapeHtml(fact.label)}</td>
<td style="padding:11px 16px;${index > 0 ? `border-top:1px solid ${HAIRLINE};` : ""}color:${INK};font-size:14px;font-weight:600;vertical-align:top;word-break:break-word;">${escapeHtml(fact.value)}</td>
</tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 22px;border:1px solid ${HAIRLINE};border-left:3px solid ${TERRACOTTA};border-radius:8px;border-collapse:separate;background:${CANVAS};">${rows}</table>`;
}

function badgeHtml(badge: NonNullable<EmailLayoutInput["badge"]>): string {
  const colors = TONE_COLORS[badge.tone];
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 0;"><tr><td style="padding:6px 12px;border-radius:999px;border:1px solid ${colors.border};background:${colors.bg};color:${colors.fg};font-family:${MONO};font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;"><span style="color:${colors.dot};">&#9679;</span>&nbsp; ${escapeHtml(badge.text)}</td></tr></table>`;
}

function brandHeader(appUrl: string | undefined): string {
  const wordmark = `<td style="vertical-align:middle;color:${ON_DARK};font-size:15px;font-weight:800;letter-spacing:0.28em;">GUARDIANS</td>`;
  const logo = appUrl
    ? `<td width="40" style="vertical-align:middle;padding-right:12px;"><img src="${escapeHtml(appUrl + LOGO_PATH)}" width="32" height="32" alt="GUARDIANS" style="display:block;border:0;outline:none;width:32px;height:32px;"></td>`
    : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><table role="presentation" cellpadding="0" cellspacing="0"><tr>${logo}${wordmark}</tr></table></td>
<td align="right" style="vertical-align:middle;color:${ON_DARK_MUTED};font-family:${MONO};font-size:10px;letter-spacing:0.18em;text-transform:uppercase;">Security Operations</td>
</tr></table>`;
}

/**
 * One frame for every GUARDIANS email: table layout and inline styles only (mail clients drop <style> and
 * flexbox), a hidden preheader for the inbox preview, and a plain-text twin with the same content.
 * The dark hero carries the brand, eyebrow, heading and status; the white card carries the content.
 */
export function renderEmail(input: EmailLayoutInput): RenderedEmail {
  const footer = input.footer ?? DEFAULT_FOOTER;
  const preheader = input.preheader ?? input.blocks[0]?.text ?? input.heading;
  const appUrl = input.appUrl?.replace(/\/+$/, "") || undefined;
  const eyebrow = input.eyebrow
    ? `<p style="margin:28px 0 10px;color:${TERRACOTTA_SOFT};font-family:${MONO};font-size:11px;font-weight:700;letter-spacing:0.22em;text-transform:uppercase;">&#9632;&nbsp; ${escapeHtml(input.eyebrow)}</p>`
    : `<p style="margin:28px 0 0;font-size:0;line-height:0;">&nbsp;</p>`;
  const button = input.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:10px 0 4px;"><tr><td style="border-radius:8px;background:${TERRACOTTA};"><a href="${escapeHtml(input.action.url)}" style="display:inline-block;padding:14px 24px;color:#FFFFFF;font-size:15px;font-weight:700;text-decoration:none;border-radius:8px;letter-spacing:0.02em;">${escapeHtml(input.action.label)}&nbsp;&nbsp;&rarr;</a></td></tr></table>
<p style="margin:12px 0 0;color:${STONE};font-size:12px;line-height:1.5;word-break:break-all;">Tombol tidak berfungsi? Salin tautan ini: <span style="color:${FOREST};">${escapeHtml(input.action.url)}</span></p>`
    : "";
  const site = appUrl
    ? `<a href="${escapeHtml(appUrl)}" style="color:${TERRACOTTA_SOFT};text-decoration:none;">${escapeHtml(appUrl.replace(/^https?:\/\//, ""))}</a>`
    : "GUARDIANS SOC";

  const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(input.heading)}</title></head>
<body style="margin:0;padding:0;background:${NIGHT};font-family:${FONT};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${NIGHT};">${escapeHtml(preheader.slice(0, 140))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${NIGHT}" style="background:${NIGHT};padding:32px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
<tr><td bgcolor="${INK}" style="background:${INK};background-image:linear-gradient(135deg,${INK} 0%,${INK_RAISED} 55%,#2A1A16 100%);padding:24px 32px 30px;border-radius:14px 14px 0 0;border-top:3px solid ${TERRACOTTA};">
${brandHeader(appUrl)}
${eyebrow}<h1 style="margin:0;color:${ON_DARK};font-size:26px;line-height:1.25;font-weight:700;letter-spacing:-0.015em;">${escapeHtml(input.heading)}</h1>
${input.badge ? badgeHtml(input.badge) : ""}
</td></tr>
<tr><td style="height:3px;font-size:0;line-height:0;background:${TERRACOTTA};background-image:linear-gradient(90deg,${TERRACOTTA} 0%,#D9826F 50%,${FOREST} 100%);">&nbsp;</td></tr>
<tr><td bgcolor="${SURFACE}" style="background:${SURFACE};padding:32px 32px 30px;">
${input.blocks.map(paragraph).join("")}${input.facts?.length ? factsTable(input.facts) : ""}${button}
</td></tr>
<tr><td bgcolor="${INK}" style="background:${INK};padding:22px 32px;border-radius:0 0 14px 14px;color:${ON_DARK_MUTED};font-size:12px;line-height:1.7;">
${escapeHtml(footer)}<br>${escapeHtml(NO_REPLY)}
<p style="margin:14px 0 0;padding-top:14px;border-top:1px solid #2E3330;font-family:${MONO};font-size:10px;letter-spacing:0.16em;text-transform:uppercase;color:#8C877E;">GUARDIANS Security Operations Center&nbsp;&middot;&nbsp;${site}</p>
</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    "GUARDIANS SOC",
    "",
    ...(input.eyebrow ? [input.eyebrow.toUpperCase()] : []),
    input.heading,
    ...(input.badge ? [`[${input.badge.text}]`] : []),
    "",
    ...input.blocks.flatMap((block) => [block.text, ""]),
    ...(input.facts?.length ? [...input.facts.map((fact) => `${fact.label}: ${fact.value}`), ""] : []),
    ...(input.action ? [`${input.action.label}: ${input.action.url}`, ""] : []),
    "--",
    footer,
    NO_REPLY,
    ...(appUrl ? [appUrl] : []),
  ].join("\n");

  return { html, text };
}
