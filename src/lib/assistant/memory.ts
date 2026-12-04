import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { detectSensitiveIndicators } from "@/lib/ai/hybrid-router";
import { assessInjection, sanitizeUserText } from "@/lib/telegram/guard";

/**
 * Long-term memory of the voice assistant: short facts per analyst (name, preferences, focus).
 * Stored on the server in .data/assistant/memory.json, keyed by a hash of the user id, never in the browser.
 */
export interface MemoryFact { text: string; savedAt: string }
export interface AssistantMemoryStore {
  list(userId: string): Promise<MemoryFact[]>;
  add(userId: string, fact: string): Promise<MemoryFact[]>;
  /** Remove facts matching `what`; "semua" (or empty) clears everything. Returns how many were removed. */
  forget(userId: string, what: string): Promise<number>;
}

export const MEMORY_LIMITS = { facts: 30, chars: 200, users: 2000 };
const SECRET_WORDS = /\b(password|kata\s*sandi|sandi|passcode|pin|otp|token|api[\s_-]*key|secret|rahasia|kunci|private\s*key|cvv|kartu\s*kredit|nik|nomor\s*ktp)\b/i;
const LONG_SECRET = /[A-Za-z0-9_\-+/=]{32,}/;

/** Clean a fact before saving. Returns null for empty, injected, secret or internal-network content. */
export function cleanFact(raw: string): string | null {
  const text = sanitizeUserText(raw).replace(/\s+/g, " ").trim().slice(0, MEMORY_LIMITS.chars);
  if (text.length < 3) return null;
  if (assessInjection(text).score > 0 || SECRET_WORDS.test(text) || LONG_SECRET.test(text)) return null;
  const internal = (process.env.INTERNAL_DOMAINS ?? "").split(",").map(d => d.trim()).filter(Boolean);
  if (detectSensitiveIndicators(text, internal).hasSensitiveData) return null;
  return text;
}

const words = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(w => w.length > 2);
const ALL = /^(semua|semuanya|seluruh|all|\*)?$/i;

export function createMemoryStore(directory = path.join(process.cwd(), ".data", "assistant"), now = () => new Date()): AssistantMemoryStore {
  type State = Record<string, MemoryFact[]>;
  const key = (userId: string) => createHash("sha256").update(`assistant-memory:${userId}`).digest("hex");
  async function transaction<T>(operation: (s: State) => T, write = true): Promise<T> {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const lock = path.join(directory, "lock");
    let acquired = false;
    for (let attempt = 0; attempt < 40 && !acquired; attempt++) {
      try { await mkdir(lock); acquired = true; } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        await new Promise(r => setTimeout(r, 50));
      }
    }
    if (!acquired) throw new Error("Assistant memory busy");
    const file = path.join(directory, "memory.json"), temporary = path.join(directory, `${randomBytes(12).toString("hex")}.tmp`);
    try {
      let state: State;
      try { state = JSON.parse(await readFile(file, "utf8")) as State; } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; state = {}; }
      const result = operation(state);
      if (write) { await writeFile(temporary, JSON.stringify(state), { mode: 0o600 }); await rename(temporary, file); }
      return result;
    } finally { await unlink(temporary).catch(() => {}); await rmdir(lock); }
  }
  return {
    list: userId => transaction(s => [...(s[key(userId)] ?? [])], false),
    add: (userId, fact) => transaction(s => {
      const text = cleanFact(fact);
      const facts = s[key(userId)] ?? [];
      if (!text) return [...facts];
      if (!s[key(userId)] && Object.keys(s).length >= MEMORY_LIMITS.users) throw new Error("Assistant memory capacity reached");
      const next = [...facts.filter(f => f.text.toLowerCase() !== text.toLowerCase()), { text, savedAt: now().toISOString() }].slice(-MEMORY_LIMITS.facts);
      s[key(userId)] = next;
      return [...next];
    }),
    forget: (userId, what) => transaction(s => {
      const facts = s[key(userId)] ?? [];
      const target = words(what);
      const keep = ALL.test(what.trim()) ? [] : facts.filter(f => { const w = words(f.text); return !target.some(t => w.some(x => x.includes(t) || t.includes(x))); });
      if (keep.length) s[key(userId)] = keep; else delete s[key(userId)];
      return facts.length - keep.length;
    }),
  };
}

let shared: AssistantMemoryStore | null = null;
export const assistantMemory = (): AssistantMemoryStore => (shared ??= createMemoryStore());
