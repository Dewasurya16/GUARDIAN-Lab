export type QrContent =
  | { kind: "url"; url: string }
  | {
      kind: "qris";
      merchantName: string;
      merchantCity: string | null;
      isStatic: boolean;
      amount: string | null;
      nmid: string | null;
      providers: string[];
      checksumValid: boolean;
    }
  | { kind: "wifi"; ssid: string; security: string }
  | OtherQrContent
  | { kind: "text"; text: string };

import { parseOtherQr, type OtherQrContent } from "@/features/qr-phishing/parse-qr-actions";

/** Same ceiling as the `target` field of /api/modules/osint. */
const MAX_URL_LENGTH = 2048;

const WEB_URL = /^https?:\/\/[^\s]+$/i;
// Scheme-less links need `www.` or a path, otherwise file names such as "laporan.pdf" match.
const BARE_LINK = /^(?:www\.(?:[a-z0-9-]+\.)+[a-z]{2,24}(?:[/?#]\S*)?|(?:[a-z0-9-]+\.)+[a-z]{2,24}\/\S*)$/i;

/** EMVCo "tag (2), length (2), value" records. Returns null when the payload is truncated. */
function parseTlv(payload: string): Map<string, string> | null {
  const records = new Map<string, string>();
  let cursor = 0;
  while (cursor < payload.length) {
    const tag = payload.slice(cursor, cursor + 2);
    const lengthText = payload.slice(cursor + 2, cursor + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lengthText)) return null;
    const end = cursor + 4 + Number(lengthText);
    if (end > payload.length) return null;
    records.set(tag, payload.slice(cursor + 4, end));
    cursor = end;
  }
  return records;
}

/** CRC-16/CCITT-FALSE, the checksum EMVCo (and therefore QRIS) stores in tag 63. */
export function crc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(input)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Merchant account templates (tags 26-51) carry the provider domain and, in tag 51, the NMID. */
function readMerchantAccounts(records: Map<string, string>) {
  const providers: string[] = [];
  let nmid: string | null = null;
  for (const [tag, value] of records) {
    const numeric = Number(tag);
    if (numeric < 26 || numeric > 51) continue;
    const template = parseTlv(value);
    if (numeric === 51) {
      nmid = template?.get("02") ?? null;
    } else {
      const provider = template?.get("00");
      if (provider) providers.push(provider);
    }
  }
  return { providers, nmid };
}

function parseQris(raw: string): QrContent | null {
  if (!raw.startsWith("000201")) return null;
  const records = parseTlv(raw);
  const merchantName = records?.get("59")?.trim();
  if (!records || !merchantName) return null;
  return {
    kind: "qris",
    merchantName,
    merchantCity: records.get("60")?.trim() || null,
    isStatic: records.get("01") === "11",
    amount: records.get("54") ?? null,
    ...readMerchantAccounts(records),
    checksumValid:
      raw.slice(-8, -4) === "6304" && crc16Ccitt(raw.slice(0, -4)) === raw.slice(-4).toUpperCase(),
  };
}

function parseWifi(raw: string): QrContent | null {
  if (!/^WIFI:/i.test(raw)) return null;
  const fields = new Map<string, string>();
  // Values may contain backslash-escaped separators, e.g. "S:Kantor\;Tamu".
  for (const match of raw.slice(5).matchAll(/([A-Z]):((?:\\.|[^;\\])*);/gi)) {
    fields.set((match[1] ?? "").toUpperCase(), (match[2] ?? "").replace(/\\(.)/g, "$1"));
  }
  const ssid = fields.get("S");
  if (!ssid) return null;
  // The password (P) is deliberately dropped so it is never rendered or sent anywhere.
  return { kind: "wifi", ssid, security: fields.get("T") || "nopass" };
}

export function parseQrContent(raw: string): QrContent {
  const text = raw.trim();
  const structured = parseQris(text) ?? parseWifi(text);
  if (structured) return structured;

  const url = WEB_URL.test(text) ? text : BARE_LINK.test(text) ? `https://${text}` : null;
  if (url && url.length <= MAX_URL_LENGTH) return { kind: "url", url };

  return parseOtherQr(text) ?? { kind: "text", text };
}
