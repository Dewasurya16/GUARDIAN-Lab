/** QR payloads that make a phone do something other than open a web page. */
export type OtherQrContent =
  | { kind: "message"; channel: "sms" | "email"; recipient: string; subject: string | null; body: string | null }
  | { kind: "phone"; number: string }
  | { kind: "contact"; name: string | null; organization: string | null; phones: string[]; emails: string[]; links: string[] }
  | { kind: "location"; latitude: number; longitude: number }
  | { kind: "app"; scheme: string; uri: string; executable: boolean };

const EXECUTABLE_SCHEMES = new Set(["javascript", "data", "vbscript", "file"]);

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** "KEY:value;" records used by MATMSG and MECARD, with backslash escapes. */
function readFields(payload: string): Array<[string, string]> {
  return Array.from(payload.matchAll(/([A-Z]+):((?:\\.|[^;\\])*);/gi), (match) => [
    (match[1] ?? "").toUpperCase(),
    (match[2] ?? "").replace(/\\(.)/g, "$1"),
  ]);
}

function message(
  channel: "sms" | "email",
  recipient: string,
  subject: string | null | undefined,
  body: string | null | undefined,
): OtherQrContent | null {
  if (!recipient.trim()) return null;
  return { kind: "message", channel, recipient: recipient.trim(), subject: subject || null, body: body || null };
}

function parseMessage(raw: string): OtherQrContent | null {
  const smsto = /^smsto:([^:]*)(?::([\s\S]*))?$/i.exec(raw);
  if (smsto) return message("sms", smsto[1] ?? "", null, smsto[2]);

  const uri = /^(sms|mailto):([^?]*)(?:\?([\s\S]*))?$/i.exec(raw);
  if (uri) {
    const query = new Map(
      (uri[3] ?? "").split("&").map((pair) => {
        const [key = "", ...value] = pair.split("=");
        return [key.toLowerCase(), decode(value.join("="))] as const;
      }),
    );
    const channel = uri[1]?.toLowerCase() === "sms" ? "sms" : "email";
    return message(channel, decode(uri[2] ?? ""), query.get("subject"), query.get("body"));
  }

  if (/^matmsg:/i.test(raw)) {
    const fields = new Map(readFields(raw.slice(7)));
    return message("email", fields.get("TO") ?? "", fields.get("SUB"), fields.get("BODY"));
  }
  return null;
}

function parseContact(raw: string): OtherQrContent | null {
  let entries: Array<[string, string]>;
  if (/^BEGIN:VCARD/i.test(raw)) {
    entries = raw.split(/\r?\n/).flatMap((line): Array<[string, string]> => {
      const colon = line.indexOf(":");
      if (colon < 0) return [];
      // "TEL;TYPE=CELL:..." keeps only the property name.
      const key = line.slice(0, colon).split(";")[0] ?? "";
      return [[key.toUpperCase(), line.slice(colon + 1).trim()]];
    });
  } else if (/^MECARD:/i.test(raw)) {
    entries = readFields(raw.slice(7));
  } else {
    return null;
  }
  const all = (key: string) => entries.filter(([k, v]) => k === key && v).map(([, v]) => v);
  return {
    kind: "contact",
    name: all("FN")[0] ?? all("N")[0]?.replace(/;+/g, " ").trim() ?? null,
    organization: all("ORG")[0]?.replace(/;+/g, " ").trim() ?? null,
    phones: all("TEL"),
    emails: all("EMAIL"),
    links: all("URL"),
  };
}

function parseLocation(raw: string): OtherQrContent | null {
  const match = /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i.exec(raw);
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { kind: "location", latitude, longitude };
}

export function parseOtherQr(raw: string): OtherQrContent | null {
  const structured = parseMessage(raw) ?? parseContact(raw) ?? parseLocation(raw);
  if (structured) return structured;

  const phone = /^tel:([+\d\s().*#-]+)$/i.exec(raw);
  if (phone) return { kind: "phone", number: (phone[1] ?? "").trim() };

  const scheme = /^([a-z][a-z0-9+.-]*):(?=\S)/i.exec(raw)?.[1]?.toLowerCase();
  if (!scheme || scheme === "http" || scheme === "https") return null;
  const executable = EXECUTABLE_SCHEMES.has(scheme);
  // Unknown schemes only count as an app link in the "scheme://" form, so "Catatan:isi" stays text.
  if (!executable && !raw.slice(scheme.length + 1).startsWith("//")) return null;
  return { kind: "app", scheme, uri: raw, executable };
}
