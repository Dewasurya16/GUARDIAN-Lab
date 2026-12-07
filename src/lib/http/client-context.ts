import { extractClientIp } from "./client-ip";

/** Who asked, as far as a security email can honestly say: the address and a short device name. */
export interface ClientContext {
  ipAddress: string | null;
  device: string;
}

export const UNKNOWN_DEVICE = "Perangkat tidak dikenali";

// Order matters: Edge and Opera also carry "Chrome/", and Chrome carries "Safari/".
const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/Edg(?:e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Version\/[\d.]+.*Safari\//, "Safari"],
];

// iPad and iPhone user agents also say "Mac OS X", and Android ones say "Linux".
const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
  [/Windows NT/, "Windows"],
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/CrOS/, "ChromeOS"],
  [/Macintosh|Mac OS X/, "macOS"],
  [/Linux/, "Linux"],
];

const MAX_UA_LENGTH = 512;

function firstMatch(ua: string, table: ReadonlyArray<[RegExp, string]>): string | null {
  return table.find(([pattern]) => pattern.test(ua))?.[1] ?? null;
}

export function summarizeUserAgent(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").slice(0, MAX_UA_LENGTH);
  if (!ua.trim()) return UNKNOWN_DEVICE;
  const browser = firstMatch(ua, BROWSERS);
  const system = firstMatch(ua, SYSTEMS);
  if (browser && system) return `${browser} di ${system}`;
  if (browser) return browser;
  if (system) return `Browser lain di ${system}`;
  return UNKNOWN_DEVICE;
}

export function readClientContext(request: Request): ClientContext {
  return { ipAddress: extractClientIp(request), device: summarizeUserAgent(request.headers.get("user-agent")) };
}

/** The rows a security email shows about the request; the IP line says so when it was not recorded. */
export function clientContextFacts(context: ClientContext): { label: string; value: string }[] {
  return [
    { label: "Alamat IP", value: context.ipAddress ?? "Tidak tercatat" },
    { label: "Perangkat", value: context.device },
  ];
}
