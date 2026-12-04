import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AnalystRole } from "@/lib/db/database.types";
import type { ToolScope } from "./registry";

/**
 * Personal access tokens for external MCP clients (/api/mcp).
 * Only a SHA-256 hash is stored; the token is shown once at creation. Each token is bound to the
 * analyst and role that created it, carries scopes (read/run/paid), expires, and can be revoked.
 */
export interface McpTokenRecord {
  id: string; name: string; prefix: string; hash: string;
  userId: string; role: AnalystRole; scopes: ToolScope[];
  createdAt: string; expiresAt: string; lastUsedAt: string | null; revokedAt: string | null;
}
export type McpTokenView = Omit<McpTokenRecord, "hash" | "userId">;
export const TOKEN_LIMITS = { perUser: 10, maxDays: 90, defaultDays: 30 };
const PREFIX = "glmcp_";

const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const view = (r: McpTokenRecord): McpTokenView => ({ id: r.id, name: r.name, prefix: r.prefix, role: r.role, scopes: r.scopes, createdAt: r.createdAt, expiresAt: r.expiresAt, lastUsedAt: r.lastUsedAt, revokedAt: r.revokedAt });

export function createTokenStore(dir = path.join(process.cwd(), ".data", "mcp")) {
  const file = path.join(dir, "tokens.json");
  let queue: Promise<unknown> = Promise.resolve();
  /** Serialize read-modify-write cycles within this process. */
  const locked = <T>(work: () => Promise<T>): Promise<T> => { const next = queue.then(work, work); queue = next.catch(() => undefined); return next; };
  async function load(): Promise<McpTokenRecord[]> {
    try { const data: unknown = JSON.parse(await readFile(file, "utf8")); return Array.isArray(data) ? data as McpTokenRecord[] : []; }
    catch { return []; }
  }
  async function save(records: McpTokenRecord[]) {
    await mkdir(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(records, null, 1), { mode: 0o600 });
    await rename(tmp, file);
  }

  return {
    async list(userId: string): Promise<McpTokenView[]> {
      return (await load()).filter(r => r.userId === userId).map(view);
    },
    /** Returns the plaintext token once. */
    create(userId: string, role: AnalystRole, input: { name: string; scopes: ToolScope[]; days?: number }, now = Date.now()) {
      return locked(async () => {
        const records = await load();
        const active = records.filter(r => r.userId === userId && !r.revokedAt && Date.parse(r.expiresAt) > now);
        if (active.length >= TOKEN_LIMITS.perUser) throw new Error("TOKEN_LIMIT");
        const token = `${PREFIX}${randomBytes(32).toString("base64url")}`;
        const days = Math.min(TOKEN_LIMITS.maxDays, Math.max(1, Math.round(input.days ?? TOKEN_LIMITS.defaultDays)));
        const record: McpTokenRecord = { id: `tok_${randomBytes(6).toString("hex")}`, name: input.name.slice(0, 60), prefix: token.slice(0, PREFIX.length + 6), hash: sha(token),
          userId, role, scopes: [...new Set(input.scopes)], createdAt: new Date(now).toISOString(), expiresAt: new Date(now + days * 86_400_000).toISOString(), lastUsedAt: null, revokedAt: null };
        await save([...records.filter(r => now - Date.parse(r.expiresAt) < 30 * 86_400_000), record]);
        return { token, record: view(record) };
      });
    },
    revoke(userId: string, id: string, now = Date.now()) {
      return locked(async () => {
        const records = await load();
        const target = records.find(r => r.id === id && r.userId === userId && !r.revokedAt);
        if (!target) return false;
        target.revokedAt = new Date(now).toISOString();
        await save(records);
        return true;
      });
    },
    /** Resolve a bearer token to its owner. Constant-time hash comparison; expired/revoked tokens fail. */
    async verify(token: string, now = Date.now()): Promise<McpTokenRecord | null> {
      if (!token.startsWith(PREFIX) || token.length > 100) return null;
      const digest = Buffer.from(sha(token), "hex");
      const record = (await load()).find(r => timingSafeEqual(Buffer.from(r.hash, "hex"), digest));
      if (!record || record.revokedAt || Date.parse(record.expiresAt) <= now) return null;
      // lastUsedAt is updated at most once per minute.
      if (!record.lastUsedAt || now - Date.parse(record.lastUsedAt) > 60_000) void locked(async () => {
        const records = await load(); const r = records.find(x => x.id === record.id);
        if (r) { r.lastUsedAt = new Date(now).toISOString(); await save(records); }
      }).catch(() => undefined);
      return record;
    },
  };
}

let store: ReturnType<typeof createTokenStore> | null = null;
export function mcpTokens() { return (store ??= createTokenStore()); }
export const mcpEnabled = () => process.env.ASSISTANT_MCP_ENABLED === "true";
