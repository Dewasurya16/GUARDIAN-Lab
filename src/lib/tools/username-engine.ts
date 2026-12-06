import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { z } from "zod";
import type { IdentityReport } from "@/features/identity-osint/types";

const Result = z.object({
  version: z.string(), checked: z.number().int().min(0).max(100),
  findings: z.array(z.object({ site: z.string().max(200), url: z.string().max(2048),
    status: z.enum(["Claimed", "Available", "Unknown", "Illegal"]),
  })).max(100),
});

export interface MaigretOptions {
  signal?: AbortSignal;
  run?: (username: string, signal?: AbortSignal) => Promise<unknown>;
}

export function runPythonScanner(engine: "Maigret" | "Sherlock", username: string, signal?: AbortSignal): Promise<unknown> {
  return runPythonScript(`${engine.toLowerCase()}_lookup.py`, [username], { signal, python: engine === "Sherlock" ? process.env.SHERLOCK_PYTHON_PATH : undefined });
}

/** The Docker image installs the scanners here (Dockerfile, MAIGRET_PYTHON_PATH). */
export const IMAGE_PYTHON = "/opt/maigret/bin/python";

/**
 * Interpreter for the scanner bridges. A configured path that does not exist on this host (for example a
 * Windows path copied into a Linux server's env file) is skipped instead of failing every scanner; the
 * project venv and the image venv come next, then the system interpreter.
 */
export function resolvePython(configured: Array<string | undefined>, options: { cwd?: string; platform?: NodeJS.Platform; exists?: (file: string) => boolean } = {}): string {
  const platform = options.platform ?? process.platform, exists = options.exists ?? existsSync;
  const local = platform === "win32" ? path.win32.join(options.cwd ?? process.cwd(), ".venv-maigret", "Scripts", "python.exe")
    : path.posix.join(options.cwd ?? process.cwd(), ".venv-maigret", "bin", "python");
  const candidates = [...configured.map(value => value?.trim()).filter((value): value is string => Boolean(value)), local, ...(platform === "win32" ? [] : [IMAGE_PYTHON])];
  // A bare command name ("python3") is looked up on PATH by the OS, so it cannot be checked here.
  return candidates.find(file => !/[\\/]/.test(file) || exists(file)) ?? (platform === "win32" ? "python.exe" : "python3");
}

/** Run a fixed bridge script in scripts/ with discrete arguments; stdout must be one JSON document. */
export function runPythonScript(scriptName: string, args: string[], options: { signal?: AbortSignal; python?: string; timeoutMs?: number } = {}): Promise<unknown> {
  const { signal } = options;
  // Fixed script and discrete arguments; request data is never shell code.
  const python = resolvePython([options.python, process.env.MAIGRET_PYTHON_PATH]);
  const script = path.join(process.cwd(), "scripts", scriptName);
  const env: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" };
  // Do not pass Supabase credentials, API keys, or app secrets to the scanner.
  for (const key of ["PATH", "Path", "SystemRoot", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE", "SSL_CERT_FILE", "SSL_CERT_DIR"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return new Promise((resolve, reject) => {
    execFile(python, ["-I", script, ...args], { shell: false, windowsHide: true, timeout: options.timeoutMs ?? 110_000,
      maxBuffer: 256 * 1024, encoding: "utf8", env, ...(signal ? { signal } : {}),
    }, (error, stdout) => {
      try {
        const data: unknown = JSON.parse(stdout);
        if (error) {
          const code = z.object({ error: z.string() }).safeParse(data);
          reject(new Error(code.success ? code.data.error : "MAIGRET_FAILED"));
        } else resolve(data);
      } catch { reject(new Error(error && "code" in error && error.code === "ENOENT" ? "PYTHON_NOT_FOUND" : "MAIGRET_FAILED")); }
    });
  });
}

/** Why a scanner bridge could not start, for the source card: interpreter missing vs package missing. */
export function scannerSetupMessage(tool: string, code: string): string {
  const fix = "Periksa server dengan: node scripts/check-osint-tools.mjs (di Docker: docker compose exec web node scripts/check-osint-tools.mjs).";
  return code === "PYTHON_NOT_FOUND"
    ? `${tool} tidak dijalankan: interpreter Python tidak ditemukan di server (MAIGRET_PYTHON_PATH, .venv-maigret, atau /opt/maigret). ${fix}`
    : `${tool} tidak dijalankan: paket atau datanya belum terpasang pada interpreter Python server (pip install -r scripts/requirements-maigret.txt). ${fix}`;
}

export function publicLink(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port ||
      isIP(url.hostname) || url.hostname.startsWith("[") || !url.hostname.includes(".") ||
      /\.(local|internal|lan|localhost|corp|onion|i2p)$/.test(url.hostname)) return undefined;
    return url.href;
  } catch { return undefined; }
}

export async function scanUsernameEngine(report: IdentityReport, engine: "Maigret" | "Sherlock", options: MaigretOptions = {}): Promise<IdentityReport> {
  try {
    const result = Result.parse(await (options.run ?? ((username,signal) => runPythonScanner(engine,username,signal)))(report.target, options.signal));
    if (result.checked !== result.findings.length || !result.checked) throw new Error("MAIGRET_FAILED");
    report.checks = result.findings.flatMap(f => {const url=publicLink(f.url);return url?[{engine,site:f.site,url,status:f.status}]:[];});
    const uncertain = result.findings.filter(f => f.status === "Unknown").length;
    const seen = new Set<string>();
    let count = 0;
    for (const finding of result.findings) {
      if (finding.status !== "Claimed") continue;
      const url = publicLink(finding.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const id = `${engine.toLowerCase()}-${count++}`;
      report.nodes.push({ id, label: finding.site, kind: "profile", evidence: "candidate", source: engine, url,
        contributors: [{engine,site:finding.site,url,originalNodeId:id}], detail: `${engine} mendeteksi username pada ${finding.site} (Claimed). Hasil dapat keliru; verifikasi profil sebelum mengaitkannya dengan seseorang.` });
      report.edges.push({ from: "target", to: id, label: "kandidat username sama", evidence: "candidate" });
      report.nodes.push({ id: `${id}-link`, label: new URL(url).hostname, kind: "social", evidence: "published", source: engine, url,
        detail: `URL profil dari pemeriksaan ${engine}; kepemilikan oleh orang yang sama belum diverifikasi.` });
      report.edges.push({ from: id, to: `${id}-link`, label: "tautan profil hasil", evidence: "published" });
    }
    report.sources.push({ name: engine, status: uncertain ? "limited" : count ? "ok" : "empty",
      message: `${count} kandidat dari ${result.checked} situs diperiksa; ${uncertain} pemeriksaan tidak pasti/gagal. Versi ${engine} ${result.version}. Cakupan maksimal 100 situs.` });
  } catch (error) {
    const missing = error instanceof Error && ["PYTHON_NOT_FOUND", "MAIGRET_NOT_INSTALLED", "SHERLOCK_NOT_INSTALLED", "SHERLOCK_DATA_MISSING"].includes(error.message);
    report.sources.push({ name: engine, status: missing ? "blocked" : "unavailable", message: missing
      ? scannerSetupMessage(engine, (error as Error).message)
      : `${engine} tidak dapat menyelesaikan pemeriksaan (koneksi, timeout, atau respons tidak valid). Ini bukan hasil nihil.` });
  }
  return report;
}
