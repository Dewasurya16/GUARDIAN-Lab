import { EMAIL_LOGO_CONTENT_ID } from "./logo";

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
  /** Public base URL of the app, linked in the footer. The logo never depends on it (see ./logo). */
  appUrl?: string;
}

export interface RenderedEmail {
  html: string;
  text: string;
}

const DEFAULT_FOOTER = "Email ini dikirim otomatis oleh GUARDIANS SOC. Jangan teruskan ke pihak di luar tim.";
const NO_REPLY = "Kotak masuk ini tidak dipantau, jadi balasan tidak akan terbaca.";

// DESIGN.md v3.0 tokens written inline because mail clients strip CSS variables and <style> blocks.
const BACKDROP = "#ECEFE9";
const CANVAS = "#F5F6F4";
const ROW_TINT = "#F9FAF8";
const SURFACE = "#FFFFFF";
const CARD_BORDER = "#D8DDD7";
const HAIRLINE = "#E0E3DF";
const OBSIDIAN = "#141312";
const OBSIDIAN_RAISED = "#1F1D1B";
const LOGO_TILE = "#252220";
const LOGO_TILE_BORDER = "#3B3530";
const FOOTER_BG = "#181715";
const FOOTER_RULE = "#2B2825";
const INK = "#161817";
const STONE = "#525955";
const ON_DARK = "#F4F1EA";
const ON_DARK_MUTED = "#B5AEA3";
const ON_DARK_SUBTLE = "#8F887E";
const FOREST = "#1E4635";
const TERRACOTTA = "#B24F3F";
const TERRACOTTA_SOFT = "#E4A195";

const TONE_COLORS: Record<EmailTone, { fg: string; bg: string; border: string; dot: string }> = {
  danger: { fg: "#FFE0DA", bg: "#3B1A15", border: "#7A3429", dot: "#F27764" },
  warn: { fg: "#F8E5BE", bg: "#342712", border: "#6E5220", dot: "#E4AF46" },
  safe: { fg: "#D2ECDA", bg: "#172D20", border: "#2D5A3D", dot: "#65C987" },
  info: { fg: "#E8E3D9", bg: "#272420", border: "#47413B", dot: "#B8B0A4" },
};

const FONT = "'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const MONO = "'SFMono-Regular',Consolas,'Liberation Mono',monospace";

function renderBlock(block: EmailBlock): string {
  const lines = escapeHtml(block.text).replace(/\r?\n/g, "<br>");
  if (block.tone === "muted") {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 18px;border:1px solid ${HAIRLINE};border-left:3px solid ${STONE};border-radius:6px;background:${CANVAS};"><tr><td style="padding:12px 15px;color:${STONE};font-size:13px;line-height:1.6;">${lines}</td></tr></table>`;
  }
  const style =
    block.tone === "strong"
      ? `color:${INK};font-size:16px;font-weight:600;line-height:1.55;`
      : `color:${INK};font-size:15px;line-height:1.68;`;
  return `<p style="margin:0 0 14px;${style}">${lines}</p>`;
}

function factsTable(facts: EmailFact[], accentColor: string): string {
  const rows = facts
    .map((fact, index) => {
      const bg = index % 2 === 1 ? ROW_TINT : SURFACE;
      const topRule = index > 0 ? `border-top:1px solid ${HAIRLINE};` : "";
      return `<tr>
<td bgcolor="${bg}" style="background:${bg};padding:11px 16px;${topRule}color:${STONE};font-family:${MONO};font-size:11px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;width:38%;vertical-align:top;">${escapeHtml(fact.label)}</td>
<td bgcolor="${bg}" style="background:${bg};padding:11px 16px;${topRule}color:${INK};font-size:14px;font-weight:600;font-variant-numeric:tabular-nums;vertical-align:top;word-break:break-word;">${escapeHtml(fact.value)}</td>
</tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 22px;border:1px solid ${HAIRLINE};border-left:3px solid ${accentColor};border-radius:8px;border-collapse:separate;overflow:hidden;background:${SURFACE};">${rows}</table>`;
}

function badgeHtml(badge: NonNullable<EmailLayoutInput["badge"]>): string {
  const colors = TONE_COLORS[badge.tone];
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:16px 0 0;"><tr><td style="padding:6px 12px;border-radius:6px;border:1px solid ${colors.border};background:${colors.bg};color:${colors.fg};font-family:${MONO};font-size:11px;font-weight:700;letter-spacing:0.11em;text-transform:uppercase;"><span style="color:${colors.dot};">&#9679;</span>&nbsp; ${escapeHtml(badge.text)}</td></tr></table>`;
}

function brandHeader(): string {
  // sendEmail attaches the PNG under this content ID whenever the HTML references it.
  const logoTile = `<td width="42" valign="middle" style="padding-right:13px;"><table role="presentation" width="42" height="42" cellpadding="0" cellspacing="0" bgcolor="${LOGO_TILE}" style="width:42px;height:42px;background:${LOGO_TILE};border:1px solid ${LOGO_TILE_BORDER};border-radius:8px;"><tr><td align="center" valign="middle" style="padding:0;"><img src="cid:${EMAIL_LOGO_CONTENT_ID}" width="26" height="26" alt="GUARDIANS" style="display:block;border:0;outline:none;width:26px;height:26px;"></td></tr></table></td>`;
  const wordmark = `<td valign="middle"><span style="display:block;color:${ON_DARK};font-size:16px;font-weight:800;letter-spacing:0.24em;line-height:1.1;white-space:nowrap;">GUARDIANS</span><span style="display:block;margin-top:4px;color:${ON_DARK_MUTED};font-family:${MONO};font-size:9.5px;letter-spacing:0.13em;text-transform:uppercase;">Security Operations Center</span></td>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle" style="padding-bottom:18px;border-bottom:1px solid ${FOOTER_RULE};"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${logoTile}${wordmark}</tr></table></td>
<td align="right" valign="middle" style="padding-bottom:18px;padding-left:12px;border-bottom:1px solid ${FOOTER_RULE};color:${ON_DARK_SUBTLE};font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;white-space:nowrap;">CSOC &middot; DFIR</td>
</tr></table>`;
}

function footerBrandBar(siteHtml: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle" style="padding-bottom:14px;border-bottom:1px solid ${FOOTER_RULE};"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td width="24" valign="middle" style="padding-right:8px;"><img src="cid:${EMAIL_LOGO_CONTENT_ID}" width="18" height="18" alt="GUARDIANS" style="display:block;border:0;outline:none;width:18px;height:18px;"></td>
<td valign="middle" style="color:${ON_DARK};font-family:${MONO};font-size:10.5px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;white-space:nowrap;">GUARDIANS SOC</td>
</tr></table></td>
<td align="right" valign="middle" style="padding-bottom:14px;padding-left:12px;border-bottom:1px solid ${FOOTER_RULE};font-family:${MONO};font-size:10.5px;letter-spacing:0.08em;">${siteHtml}</td>
</tr></table>`;
}

/**
 * Shared editorial-architectural email frame for every GUARDIANS dispatch:
 * table layout and inline styles only (mail clients drop <style> and flexbox),
 * an inline `cid:` brand mark that renders offline/on localhost, and a plain-text twin.
 */
export function renderEmail(input: EmailLayoutInput): RenderedEmail {
  const footer = input.footer ?? DEFAULT_FOOTER;
  const preheader = input.preheader ?? input.blocks[0]?.text ?? input.heading;
  const appUrl = input.appUrl?.replace(/\/+$/, "") || undefined;
  const isAlert = input.badge?.tone === "danger" || input.badge?.tone === "warn";
  const accentColor = isAlert ? TERRACOTTA : FOREST;
  const ctaColor = input.badge?.tone === "danger" ? TERRACOTTA : FOREST;

  const eyebrow = input.eyebrow
    ? `<p style="margin:22px 0 8px;color:${TERRACOTTA_SOFT};font-family:${MONO};font-size:11px;font-weight:700;letter-spacing:0.2em;text-transform:uppercase;">&#9632;&nbsp; ${escapeHtml(input.eyebrow)}</p>`
    : `<p style="margin:22px 0 0;font-size:0;line-height:0;">&nbsp;</p>`;

  const button = input.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 4px;"><tr><td bgcolor="${ctaColor}" style="border-radius:6px;background:${ctaColor};"><a href="${escapeHtml(input.action.url)}" style="display:inline-block;padding:13px 24px;color:#FFFFFF;font-size:14.5px;font-weight:700;text-decoration:none;border-radius:6px;letter-spacing:0.02em;">${escapeHtml(input.action.label)}&nbsp;&nbsp;&rarr;</a></td></tr></table>
<p style="margin:12px 0 0;color:${STONE};font-size:12px;line-height:1.55;word-break:break-all;">Tombol tidak berfungsi? Salin tautan ini: <span style="color:${FOREST};">${escapeHtml(input.action.url)}</span></p>`
    : "";

  const site = appUrl
    ? `<a href="${escapeHtml(appUrl)}" style="color:${TERRACOTTA_SOFT};text-decoration:none;">${escapeHtml(appUrl.replace(/^https?:\/\//, ""))}</a>`
    : `<span style="color:${ON_DARK_SUBTLE};">Portal Internal</span>`;

  const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(input.heading)}</title></head>
<body style="margin:0;padding:0;background:${BACKDROP};font-family:${FONT};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${BACKDROP};">${escapeHtml(preheader.slice(0, 140))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${BACKDROP}" style="background:${BACKDROP};padding:32px 14px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;border:1px solid ${CARD_BORDER};border-radius:12px;border-collapse:separate;overflow:hidden;background:${SURFACE};">
<tr><td style="padding:0;font-size:0;line-height:0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="72%" height="4" bgcolor="${FOREST}" style="height:4px;font-size:0;line-height:0;background:${FOREST};border-radius:11px 0 0 0;">&nbsp;</td>
<td width="28%" height="4" bgcolor="${TERRACOTTA}" style="height:4px;font-size:0;line-height:0;background:${TERRACOTTA};border-radius:0 11px 0 0;">&nbsp;</td>
</tr></table>
</td></tr>
<tr><td bgcolor="${OBSIDIAN}" style="background:${OBSIDIAN};background-image:linear-gradient(145deg,${OBSIDIAN} 0%,${OBSIDIAN_RAISED} 68%,#261B18 100%);padding:24px 32px 28px;">
${brandHeader()}
${eyebrow}<h1 style="margin:0;color:${ON_DARK};font-size:24px;line-height:1.3;font-weight:700;letter-spacing:-0.015em;">${escapeHtml(input.heading)}</h1>
${input.badge ? badgeHtml(input.badge) : ""}
</td></tr>
<tr><td bgcolor="${SURFACE}" style="background:${SURFACE};padding:30px 32px 28px;">
${input.blocks.map(renderBlock).join("")}${input.facts?.length ? factsTable(input.facts, accentColor) : ""}${button}
</td></tr>
<tr><td bgcolor="${FOOTER_BG}" style="background:${FOOTER_BG};padding:22px 32px;border-radius:0 0 11px 11px;color:${ON_DARK_MUTED};font-size:12px;line-height:1.68;">
${footerBrandBar(site)}
<p style="margin:14px 0 0;color:${ON_DARK_MUTED};font-size:12px;line-height:1.65;">${escapeHtml(footer)}<br>${escapeHtml(NO_REPLY)}</p>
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
