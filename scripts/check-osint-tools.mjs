#!/usr/bin/env node
/**
 * Checks what OSINT Identitas needs on this server: the Python interpreter and scanner packages, the bridge
 * scripts, and which API keys are set. Prints SET/missing only, never key values.
 *
 *   node scripts/check-osint-tools.mjs
 *   docker compose exec web node scripts/check-osint-tools.mjs
 *
 * Exit code 1 when a scanner cannot run. Uses Node built-ins only (works in the standalone Docker image).
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const cwd = process.cwd();
// Outside Docker the app reads .env.local itself; load it here too so the check sees the same values.
if (existsSync(path.join(cwd, ".env.local")) && typeof process.loadEnvFile === "function") process.loadEnvFile(path.join(cwd, ".env.local"));

const win = process.platform === "win32";
const IMAGE_PYTHON = "/opt/maigret/bin/python";
const local = win ? path.win32.join(cwd, ".venv-maigret", "Scripts", "python.exe") : path.posix.join(cwd, ".venv-maigret", "bin", "python");
// Same order as resolvePython() in src/lib/tools/username-engine.ts.
const configured = [process.env.MAIGRET_PYTHON_PATH, process.env.SHERLOCK_PYTHON_PATH].map(v => v?.trim()).filter(Boolean);
for (const value of configured) if (/[\\/]/.test(value) && !existsSync(value)) console.log(`! Path interpreter di env tidak ada di server ini dan dilewati: ${value}`);
const candidates = [process.env.MAIGRET_PYTHON_PATH?.trim(), local, ...(win ? [] : [IMAGE_PYTHON])].filter(Boolean);
const python = candidates.find(file => !/[\\/]/.test(file) || existsSync(file)) ?? (win ? "python.exe" : "python3");

let failed = false;
const ok = (label, detail = "") => console.log(`OK      ${label}${detail ? `  ${detail}` : ""}`);
const bad = (label, detail = "") => { failed = true; console.log(`GAGAL   ${label}${detail ? `  ${detail}` : ""}`); };

console.log(`Interpreter: ${python}`);
let pythonWorks = false;
try {
  ok("Python", execFileSync(python, ["-I", "-c", "import sys; print(sys.version.split()[0])"], { encoding: "utf8", timeout: 20_000, windowsHide: true }).trim());
  pythonWorks = true;
} catch {
  bad("Python", "interpreter tidak dapat dijalankan. Pasang Python 3 dan venv: python3 -m venv .venv-maigret && .venv-maigret/bin/pip install -r scripts/requirements-maigret.txt");
}

const packages = [["maigret", "Maigret"], ["sherlock-project", "Sherlock"], ["holehe", "holehe (registrasi email)"], ["ignorant", "ignorant (registrasi nomor)"], ["user-scanner", "user-scanner"]];
if (pythonWorks) for (const [name, label] of packages) {
  try {
    const version = execFileSync(python, ["-I", "-c", `import importlib.metadata as m; print(m.version(${JSON.stringify(name)}))`], { encoding: "utf8", timeout: 20_000, windowsHide: true }).trim();
    ok(label, version);
  } catch { bad(label, `paket ${name} belum terpasang: ${python} -m pip install -r scripts/requirements-maigret.txt`); }
}

for (const script of ["maigret_lookup.py", "sherlock_lookup.py", "holehe_lookup.py", "ignorant_lookup.py", "user_scanner_lookup.py"]) {
  if (existsSync(path.join(cwd, "scripts", script))) ok(`scripts/${script}`);
  else bad(`scripts/${script}`, `tidak ada di ${path.join(cwd, "scripts")}; jalankan dari folder aplikasi`);
}

const flag = name => process.env[name]?.trim() || "(default)";
console.log(`\nSaklar: IDENTITY_REGISTRATION_CHECKS=${flag("IDENTITY_REGISTRATION_CHECKS")} USER_SCANNER_ENABLED=${flag("USER_SCANNER_ENABLED")} APIFY_LOCATION_PROFILING=${flag("APIFY_LOCATION_PROFILING")}`);
const placeholder = value => /^(?:your[-_]|placeholder|changeme)/i.test(value);
for (const [name, use, required] of [
  ["APIFY_API_TOKEN", "Instagram, Bot Detector, Google Maps, profiling lokasi", true],
  ["TWITTERAPI_IO_API_KEY", "metrik akun X", true],
  ["GROQ_API_KEY", "narasi AI OSINT", false],
  ["GRAVATAR_API_KEY", "profil Gravatar (tanpa kunci: publik, dibatasi)", false],
]) {
  const value = process.env[name]?.trim() ?? "";
  if (value && !placeholder(value)) ok(name, `SET (${use})`);
  else if (required) bad(name, `kosong; ${use} akan tampil "Diblokir"`);
  else console.log(`-       ${name}  kosong (opsional: ${use})`);
}

console.log(failed ? "\nAda yang belum siap; perbaiki baris GAGAL lalu restart aplikasi." : "\nSemua alat OSINT Identitas siap.");
process.exitCode = failed ? 1 : 0;
