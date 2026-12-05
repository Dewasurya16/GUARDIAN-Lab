import type { DataType, HashType, LeakRecord } from "./types";

/**
 * Turns OsintCat rows (fields differ per breach) into LeakRecords for one domain. Values that are only
 * shown by type (address, date of birth, national ID, IP, unknown fields) are dropped here; the password
 * and phone stay in the record until buildBreachReport masks them.
 */

const NOT_A_PASSWORD = new Set(["n/a", "na", "null", "none", "-", "?"]);
const ALIASES = {
  email: ["email", "e-mail", "mail", "email_address"],
  username: ["username", "user", "login", "user_name"],
  password: ["password", "pass", "passwd", "plaintext"],
  hash: ["hash", "password_hash", "hashed_password", "passwordhash"],
  name: ["name", "full_name", "fullname"],
  firstName: ["first_name", "firstname"],
  lastName: ["last_name", "lastname"],
  phone: ["phone", "phone_number", "mobile", "telephone", "tel"],
  address: ["address", "street", "city", "zip", "postal_code", "postcode", "state"],
  dob: ["dob", "birthdate", "birth_date", "date_of_birth", "birthday"],
  ip: ["ip", "lastip", "last_ip", "ip_address", "regip"],
  nik: ["nik", "ssn", "national_id", "ktp", "nin"],
  origin: ["source_db", "database", "source", "breach", "db", "breach_name"],
  date: ["date", "breach_date", "leak_date"],
  url: ["url", "site", "website", "host"],
} as const;
/** Bookkeeping fields that are not personal data. */
const META = new Set(["id", "_id", "_domain", "domain", "salt", "country"]);
const KNOWN = new Set<string>([...Object.values(ALIASES).flat(), ...META]);

export function isUsablePassword(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && !NOT_A_PASSWORD.has(value.trim().toLowerCase());
}

export function detectHashType(value: string): HashType {
  const v = value.trim();
  if (/^\$2[aby]?\$/.test(v)) return "bcrypt";
  if (/^[a-f0-9]{32}$/i.test(v)) return "md5";
  if (/^[a-f0-9]{40}$/i.test(v)) return "sha1";
  if (/^[a-f0-9]{64}$/i.test(v)) return "sha256";
  return "lainnya";
}

/** Hash formats with no HashType of their own: crypt ($1$ $5$ $6$, phpass $P$/$H$, argon2), MySQL 4.1+ and SHA-512 hex. */
const OTHER_HASH = /^(?:\$(?:1|5|6|P|H|apr1|argon2(?:id|i|d))\$|\*[a-f0-9]{40}$|[a-f0-9]{128}$)/i;

/** A value in a password field that is really a hash (breaches often store hashes under "password"). */
export function isHashLike(value: string): boolean {
  return detectHashType(value) !== "lainnya" || OTHER_HASH.test(value.trim());
}

export function maskPassword(pw: string): { masked: string; length: number } {
  const chars = [...pw];
  const length = chars.length;
  if (length < 6) return { masked: "•".repeat(length), length };
  return { masked: chars[0] + "•".repeat(Math.min(length - 2, 12)) + chars[length - 1], length };
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const plus = phone.trim().startsWith("+") ? "+" : "";
  if (digits.length < 8) return plus + "•".repeat(digits.length);
  return plus + digits.slice(0, 4) + "•".repeat(digits.length - 7) + digits.slice(-3);
}

/** Scheme, host and path only (query and fragment can carry tokens); http/https only. */
export function cleanUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin + (url.pathname === "/" ? "" : url.pathname);
  } catch { return null; }
}

const hostOf = (value: string): string | null => {
  const v = value.trim().toLowerCase();
  if (v.includes("@") && !v.includes("/")) return v.slice(v.lastIndexOf("@") + 1).replace(/\.+$/, "") || null;
  try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(v) ? v : `https://${v}`).hostname.replace(/\.+$/, ""); } catch { return null; }
};

/** The e-mail domain, or the URL/host, is `domain` or a subdomain of it. */
export function belongsTo(domain: string, value: string): boolean {
  const host = hostOf(value);
  return !!host && (host === domain || host.endsWith(`.${domain}`));
}

const text = (value: unknown): string | undefined => {
  if (typeof value === "number") return String(value);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
};
const lowerKeys = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]));
const pick = (row: Record<string, unknown>, keys: readonly string[]) => { for (const k of keys) { const v = text(row[k]); if (v) return v; } return undefined; };
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
/** The first usable secret under `keys`: numbers count (a dump may store 123456 as a number), placeholders do not. */
const secretOf = (row: Record<string, unknown>, keys: readonly string[]) =>
  keys.map(k => (typeof row[k] === "number" ? String(row[k]) : row[k])).find(isUsablePassword);

function accountOf(email?: string, username?: string): string | undefined {
  if (email && email.includes("@")) return email.toLowerCase();
  if (username) return username.includes("@") ? username.toLowerCase() : username;
  return undefined;
}

/**
 * Rows that could not be read (no account under a known field, or not a row at all) are counted, not
 * silently dropped: a source with unread rows is not a complete answer. Rows of other domains are not counted.
 */
export interface ReadResult { records: LeakRecord[]; unreadable: number }

export function readBreachRows(rows: unknown[], domain: string): ReadResult {
  const records: LeakRecord[] = [];
  let unreadable = 0;
  for (const raw of rows) {
    if (!isObject(raw)) { unreadable++; continue; }
    const row = lowerKeys(raw);
    const email = pick(row, ALIASES.email);
    const username = pick(row, ALIASES.username);
    const url = pick(row, ALIASES.url);
    const account = accountOf(email, username);
    if (!account) { unreadable++; continue; }
    const relevant = [email, username, url].some(value => value && belongsTo(domain, value));
    if (!relevant) continue;

    const dataTypes = new Set<DataType>();
    if (email) dataTypes.add("email");
    if (username && username.toLowerCase() !== email?.toLowerCase()) dataTypes.add("username");
    const record: LeakRecord = { source: "breach_db", account, dataTypes: [] };

    const passwordValue = secretOf(row, ALIASES.password);
    const hashValue = secretOf(row, ALIASES.hash);
    if (passwordValue && isHashLike(passwordValue)) {
      record.hashType = detectHashType(passwordValue); dataTypes.add("hash");
    } else if (passwordValue) {
      record.password = passwordValue; dataTypes.add("kata_sandi");
    }
    if (hashValue && !record.hashType) { record.hashType = detectHashType(hashValue); dataTypes.add("hash"); }

    const name = pick(row, ALIASES.name) ?? ([pick(row, ALIASES.firstName), pick(row, ALIASES.lastName)].filter(Boolean).join(" ") || undefined);
    if (name) { record.name = name; dataTypes.add("nama"); }
    const phone = pick(row, ALIASES.phone);
    if (phone) { record.phone = phone; dataTypes.add("telepon"); }
    if (pick(row, ALIASES.address)) dataTypes.add("alamat");
    if (pick(row, ALIASES.dob)) dataTypes.add("tanggal_lahir");
    if (pick(row, ALIASES.ip)) dataTypes.add("ip");
    if (pick(row, ALIASES.nik)) dataTypes.add("nik");
    if (Object.entries(row).some(([k, v]) => !KNOWN.has(k) && text(v))) dataTypes.add("lainnya");

    const system = url ? cleanUrl(url) : null;
    if (system) record.system = system;
    const origin = pick(row, ALIASES.origin);
    if (origin) record.origin = origin;
    const date = pick(row, ALIASES.date);
    if (date) record.date = date;
    record.dataTypes = [...dataTypes];
    records.push(record);
  }
  return { records, unreadable };
}

export function normalizeBreachRows(rows: unknown[], domain: string): LeakRecord[] {
  return readBreachRows(rows, domain).records;
}

// The URL is read from the left (scheme, host, optional port, path up to the first colon), then the login;
// everything after that is the password, which may itself contain colons.
const WITH_SCHEME = /^([a-z][a-z0-9+.-]*:\/\/[^/\s:]+(?::\d+)?(?:\/[^:]*)?):([^:]+):(.*)$/i;
const BARE_HOST = /^([^/\s:@]+\.[^/\s:@]+(?::\d+)?(?:\/[^:]*)?):([^:]+):(.*)$/;
const COMBO = /^([^\s:@]+@[^\s:@]+\.[^\s:@]+):(.+)$/;

/** Reads `url:login:password` (with or without a scheme) or an `email:password` combo line. */
function splitStealerLine(line: string): { url?: string; login: string; password: string } | null {
  const full = WITH_SCHEME.exec(line) ?? BARE_HOST.exec(line);
  if (full) return { url: full[1]!, login: full[2]!, password: full[3]! };
  const combo = COMBO.exec(line);
  return combo ? { login: combo[1]!, password: combo[2]! } : null;
}

export function readStealerRows(rows: unknown[], domain: string): ReadResult {
  const records: LeakRecord[] = [];
  let unreadable = 0;
  for (const raw of rows) {
    let url: string | undefined, login: string | undefined, password: unknown, date: string | undefined;
    if (typeof raw === "string") {
      const parts = splitStealerLine(raw.trim());
      if (!parts) { unreadable++; continue; }
      ({ url, login, password } = parts);
    } else if (isObject(raw)) {
      const row = lowerKeys(raw);
      url = pick(row, ["url", "host", "domain", "site"]);
      login = pick(row, ["login", "username", "user", "email"]);
      password = secretOf(row, ["password", "pass"]);
      date = pick(row, ["date", "created", "log_date"]);
    } else { unreadable++; continue; }
    const account = accountOf(undefined, login);
    if (!account) { unreadable++; continue; }
    if (!(belongsTo(domain, account) || (url && belongsTo(domain, url)))) continue;
    const dataTypes: DataType[] = [account.includes("@") ? "email" : "username"];
    const record: LeakRecord = { source: "stealer_logs", account, dataTypes, origin: "Log infostealer" };
    if (isUsablePassword(password)) { record.password = password; dataTypes.push("kata_sandi"); }
    const system = url ? cleanUrl(url) : null;
    if (system) record.system = system;
    if (date) record.date = date;
    records.push(record);
  }
  return { records, unreadable };
}

export function normalizeStealerRows(rows: unknown[], domain: string): LeakRecord[] {
  return readStealerRows(rows, domain).records;
}
