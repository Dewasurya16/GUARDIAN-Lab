import type { SourceId, SourceResult } from "@/features/data-breach/types";

/**
 * OsintCat lookups for one domain (https://docs.osintcat.net): breach databases (/api/domain, or
 * /api/breach when /api/domain is retired) and infostealer/combo lists (/api/database-search).
 * Each call counts against the account's daily allowance and may be charged after it, so nothing here
 * retries a lookup. Status messages are fixed text: provider error bodies are never echoed.
 */

const BASE = "https://www.osintcat.net/api";
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RECORDS = 5_000;

type Body = { ok: true; status: number; json: unknown } | { ok: false; status: number; unreadable: true };
interface Options { apiKey?: string; fetchImpl?: typeof fetch; timeoutMs?: number; maxRecords?: number }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const codeOf = (body: unknown) => isObject(body) ? String(body.code ?? body.error ?? "") : "";

export function sourceFromResponse(id: SourceId, status: number, body: unknown, records: number): SourceResult {
  const result = (s: SourceResult["status"], message: string): SourceResult => ({ id, status: s, message, records });
  const code = codeOf(body);
  if (status === 200) return records ? result("berhasil", `${records} catatan ditemukan.`) : result("tidak_ada_hasil", "Tidak ada catatan untuk domain ini.");
  if (status === 404) return result("tidak_ada_hasil", "Tidak ada catatan untuk domain ini.");
  if (status === 401) return result("akses_ditolak", "Kunci API OsintCat tidak dikenali.");
  if (status === 403) {
    if (code === "UPGRADE_REQUIRED") return result("akses_ditolak", "Paket OsintCat tanpa akses API (perlu paket Researcher atau lebih tinggi).");
    if (code === "insufficient_scope") return result("akses_ditolak", "Kunci API tidak punya izin osint:read.");
    if (code === "IP_UNAUTHORIZED") return result("akses_ditolak", "Alamat IP server tidak diizinkan untuk kunci API ini.");
    return result("akses_ditolak", "Kunci API OsintCat ditolak (dicabut, kedaluwarsa, atau modul tidak termasuk paket).");
  }
  if (status === 402) return result("kuota_habis", "Saldo OsintCat tidak cukup untuk lookup ini.");
  if (status === 429) return result("kuota_habis", code === "LIMIT_REACHED"
    ? "Jatah lookup harian OsintCat habis (reset pukul 00:00 UTC)."
    : "Terlalu banyak permintaan ke OsintCat; coba lagi sebentar.");
  if (status === 424) return result("gangguan", "Sumber data OsintCat gagal atau terlalu lambat (tidak ditagih).");
  return result("gangguan", `OsintCat menjawab HTTP ${status}.`);
}

async function request(url: string, opts: Required<Pick<Options, "apiKey" | "fetchImpl" | "timeoutMs">>): Promise<Body> {
  const res = await opts.fetchImpl(url, { headers: { "X-API-KEY": opts.apiKey, accept: "application/json" }, signal: AbortSignal.timeout(opts.timeoutMs), cache: "no-store" });
  const text = await res.text();
  try { return { ok: true, status: res.status, json: text ? JSON.parse(text) : null }; }
  catch { return { ok: false, status: res.status, unreadable: true }; }
}

/** The record array of a 200 answer, or null when the shape is not one OsintCat documents. */
function rowsOf(json: unknown, keys: string[]): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (!isObject(json)) return null;
  for (const key of keys) if (Array.isArray(json[key])) return json[key] as unknown[];
  return json.results_count === 0 ? [] : null;
}

const failure = (id: SourceId, error: unknown): SourceResult => {
  const name = error instanceof Error ? error.name : "";
  return { id, status: "gangguan", records: 0, message: name === "TimeoutError" || name === "AbortError"
    ? "OsintCat tidak menjawab tepat waktu." : "Tidak bisa menghubungi OsintCat." };
};

async function lookup(id: SourceId, urls: string[], keys: string[], opts: Required<Pick<Options, "apiKey" | "fetchImpl" | "timeoutMs">>, max: number) {
  try {
    let body = await request(urls[0]!, opts);
    if (body.status === 410 && urls[1]) body = await request(urls[1], opts);
    if (body.status === 200) {
      const rows = body.ok ? rowsOf(body.json, keys) : null;
      if (!body.ok || !rows) return { source: { id, status: "gangguan", records: 0, message: "Jawaban OsintCat tidak bisa dibaca." } as SourceResult, rows: [], capped: false };
      return { source: sourceFromResponse(id, 200, body.json, rows.length), rows: rows.slice(0, max), capped: rows.length > max };
    }
    return { source: sourceFromResponse(id, body.status, body.ok ? body.json : null, 0), rows: [], capped: false };
  } catch (error) {
    return { source: failure(id, error), rows: [], capped: false };
  }
}

export async function fetchDomainLeaks(domain: string, options: Options): Promise<{ sources: SourceResult[]; breachRows: unknown[]; stealerRows: unknown[]; capped: boolean }> {
  if (!options.apiKey) {
    const source = (id: SourceId): SourceResult => ({ id, status: "belum_dikonfigurasi", records: 0, message: "OSINTCAT_API_KEY belum diisi." });
    return { sources: [source("breach_db"), source("stealer_logs")], breachRows: [], stealerRows: [], capped: false };
  }
  const opts = { apiKey: options.apiKey, fetchImpl: options.fetchImpl ?? fetch, timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS };
  const max = options.maxRecords ?? DEFAULT_MAX_RECORDS;
  const q = encodeURIComponent(domain);
  const [breach, stealer] = await Promise.all([
    lookup("breach_db", [`${BASE}/domain?query=${q}`, `${BASE}/breach?query=${q}`], ["breach_data", "results", "data"], opts, max),
    lookup("stealer_logs", [`${BASE}/database-search?query=${q}&type=domain`], ["results"], opts, max),
  ]);
  return { sources: [breach.source, stealer.source], breachRows: breach.rows, stealerRows: stealer.rows, capped: breach.capped || stealer.capped };
}
