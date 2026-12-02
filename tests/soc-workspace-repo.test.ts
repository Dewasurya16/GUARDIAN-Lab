import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { sanitizeAuditMetadata } from "@/features/soc-workspace/audit-sanitizer";
import {
  ApprovalConflictError,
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
  it("persists created incidents to disk and automatically records an audit log", async () => {
    const storeFile = createTempStoreFile();
    const repoA = createSimulationRepository(storeFile);

    const created = await repoA.createIncident(
      {
        title: "Indikasi phishing portal kepegawaian",
        description: "Domain mirip instansi dilaporkan dari unit keuangan.",
        severity: "high",
        dataClassification: "public_ioc",
        sourceModule: "osint_phishing",
      },
      {
        userId: "11111111-1111-4111-8111-111111111111",
        email: "analyst@instansi.local",
        role: "soc_analyst",
      },
    );

    // Re-instantiate against the same JSON file to prove persistence across reloads
    const repoB = createSimulationRepository(storeFile);
    const incidents = await repoB.listIncidents();
    const logs = await repoB.listAuditLogs();

    expect(incidents.some((item) => item.id === created.id)).toBe(true);
    expect(logs.some((log) => log.resourceId === created.id && log.action === "incident_created")).toBe(
      true,
    );
  });

  it("enforces decisionReason >= 5 chars, atomic pending->approved transition, and 409 Conflict on duplicate decision", async () => {
    const storeFile = createTempStoreFile();
    const repo = createSimulationRepository(storeFile);
    const approvals = await repo.listApprovals();
    const pendingItem = approvals.find((item) => item.status === "pending");
    expect(pendingItem).toBeDefined();

    const actor = {
      userId: "11111111-1111-4111-8111-111111111111",
      email: "analyst@instansi.local",
      role: "soc_analyst" as const,
    };

    await expect(
      repo.decideApproval(
        pendingItem!.id,
        { decision: "approved", decisionReason: "ok" },
        actor,
      ),
    ).rejects.toThrow(/minimal 5 karakter/i);

    const auditCountBefore = (await repo.listAuditLogs()).length;

    const decided = await repo.decideApproval(
      pendingItem!.id,
      {
        decision: "approved",
        decisionReason: "Target telah diverifikasi milik instansi dan sesuai surat tugas.",
      },
      actor,
    );

    expect(decided.status).toBe("approved");
    expect(decided.decidedBy).toBe(actor.userId);

    const auditCountAfterFirst = (await repo.listAuditLogs()).length;
    expect(auditCountAfterFirst).toBe(auditCountBefore + 1);

    // Second decision on the same item MUST fail with 409 Conflict and write zero extra audit logs
    await expect(
      repo.decideApproval(
        pendingItem!.id,
        {
          decision: "rejected",
          decisionReason: "Percobaan ubah keputusan yang sudah selesai.",
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ApprovalConflictError);

    const auditCountAfterConflict = (await repo.listAuditLogs()).length;
    expect(auditCountAfterConflict).toBe(auditCountAfterFirst);
  });

  it("creates a pending HITL remediation approval with auto-linked incident and immutable audit entry", async () => {
    const storeFile = createTempStoreFile();
    const repo = createSimulationRepository(storeFile);
    const actor = {
      userId: "11111111-1111-4111-8111-111111111111",
      email: "analyst@instansi.local",
      role: "soc_analyst" as const,
    };

    const approval = await repo.createApproval(
      {
        actionType: "os_hardening_remediation",
        targetResource: "LAPTOP-PEGAWAI-014",
        riskLevel: "critical",
        actionSummary:
          "Persetujuan penerapan skrip hardening BitLocker, Firewall, dan penonaktifan SMBv1.",
        payload: { currentScore: 0, projectedScore: 100 },
      },
      actor,
    );

    expect(approval.status).toBe("pending");
    expect(approval.targetResource).toBe("LAPTOP-PEGAWAI-014");
    expect(approval.incidentId).toBeTruthy();

    const approvals = await repo.listApprovals("pending");
    expect(approvals.some((item) => item.id === approval.id)).toBe(true);

    const logs = await repo.listAuditLogs();
    expect(
      logs.some(
        (log) =>
          log.action === "hitl_approval_requested" && log.resourceId === approval.id,
      ),
    ).toBe(true);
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
