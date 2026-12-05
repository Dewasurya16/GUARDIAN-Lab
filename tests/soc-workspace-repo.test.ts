import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { sanitizeAuditMetadata } from "@/features/soc-workspace/audit-sanitizer";
import {
  appendSimulationScanJob,
  createSimulationRepository,
} from "@/features/soc-workspace/sim-store";

const tempDirs: string[] = [];

function createTempStoreFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guardians-sim-"));
  tempDirs.push(dir);
  return path.join(dir, "sim-store.json");
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Supabase Connection Readiness (src/lib/db/connection-mode.ts)", () => {
  it("returns false for missing or placeholder env values and true for valid config", () => {
    expect(isSupabaseConfigured({})).toBe(false);

    expect(
      isSupabaseConfigured({
        NEXT_PUBLIC_SUPABASE_URL: "https://your-project-ref.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "your-supabase-anon-key-placeholder",
      }),
    ).toBe(false);

    expect(
      isSupabaseConfigured({
        NEXT_PUBLIC_SUPABASE_URL: "https://guardians-instansi.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real-token",
      }),
    ).toBe(true);
  });
});

describe("Audit Metadata Sanitizer", () => {
  it("strips credentials, tokens, and raw sensitive payloads recursively", () => {
    const cleaned = sanitizeAuditMetadata({
      module: "osint_phishing",
      token: "secret-jwt",
      apiKey: "gemini-secret",
      rawPayload: "sensitive dump",
      nested: {
        authorization: "Bearer abc",
        safeField: "ok",
      },
    });

    expect(cleaned.module).toBe("osint_phishing");
    expect(cleaned.token).toBe("[REDACTED]");
    expect(cleaned.apiKey).toBe("[REDACTED]");
    expect(cleaned.rawPayload).toBe("[REDACTED]");
    expect((cleaned.nested as Record<string, unknown>).authorization).toBe("[REDACTED]");
    expect((cleaned.nested as Record<string, unknown>).safeField).toBe("ok");
  });
});

describe("Persistent Simulation SOC Repository (src/features/soc-workspace/sim-store.ts)", () => {
  it("counts scans from the last 7 days and all audit entries for the overview", async () => {
    const storeFile = createTempStoreFile();
    const repo = createSimulationRepository(storeFile);
    const day = 86_400_000;
    const now = Date.now();
    for (const ageDays of [0, 3, 8]) {
      appendSimulationScanJob(
        { queue_name: "guardians-osint", bullmq_job_id: null, module: "osint_phishing", status: "completed", result: {}, completed_at: null,
          created_at: new Date(now - ageDays * day).toISOString() },
        storeFile,
      );
    }
    await repo.appendAuditLog({ actorType: "user", action: "scan_done", resourceType: "scan_job", dataClassification: "public_ioc" });

    const metrics = await repo.getOverviewMetrics();
    expect(metrics).toEqual({ scansLast7Days: 2, totalAuditLogs: 1, isSimulationMode: true });
  });

  it("keeps audit logs and scan history from a store file written before incidents and approvals were removed", async () => {
    const storeFile = createTempStoreFile();
    const legacyLog = { id: "l1", incidentId: null, actorId: null, actorType: "user", action: "legacy_action", resourceType: "x", resourceId: null,
      dataClassification: "public_ioc", modelProvider: null, modelName: null, metadata: {}, createdAt: "2026-12-01T00:00:00.000Z" };
    fs.writeFileSync(storeFile, JSON.stringify({ version: 1, incidents: [{ id: "i1" }], approvals: [{ id: "a1" }], auditLogs: [legacyLog], scanJobs: [] }));

    const logs = await createSimulationRepository(storeFile).listAuditLogs();
    expect(logs.map((log) => log.action)).toEqual(["legacy_action"]);
  });

  it("hard-blocks simulation repository creation when NODE_ENV is production", () => {
    const originalEnv = process.env.NODE_ENV;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      expect(() => createSimulationRepository(createTempStoreFile())).toThrow(
        /production/i,
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = originalEnv;
    }
  });
});
