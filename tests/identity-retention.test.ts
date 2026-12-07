import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  identityRetentionDays,
  purgeExpiredIdentityHistory,
  simulationRetentionStore,
  supabaseRetentionStore,
} from "@/features/scan-history/retention";
import { appendSimulationScanJob, listSimulationScanJobs } from "@/features/soc-workspace/sim-store";

const NOW = new Date("2026-12-07T00:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function seededStore() {
  const dir = mkdtempSync(path.join(tmpdir(), "retention-"));
  dirs.push(dir);
  const file = path.join(dir, "sim-store.json");
  const add = (queue: string, created: string, incident: string | null, label: string) =>
    appendSimulationScanJob({ queue_name: queue, bullmq_job_id: null, module: "osint_phishing", status: "completed", payload: { label }, result: null, incident_id: incident, created_at: created, completed_at: created }, file);
  add("guardians-identity", daysAgo(120), null, "old-identity");
  add("guardians-identity", daysAgo(120), "11111111-1111-4111-8111-111111111111", "old-identity-in-case");
  add("guardians-identity", daysAgo(10), null, "recent-identity");
  add("guardians-osint", daysAgo(400), null, "old-domain-osint");
  const labels = () => listSimulationScanJobs({ limit: 50 }, file).map((job) => (job.payload as { label: string }).label).sort();
  return { file, labels };
}

describe("identity OSINT history retention", () => {
  it("reads IDENTITY_HISTORY_RETENTION_DAYS within 1–3650 and falls back to 90", () => {
    expect(identityRetentionDays({})).toBe(90);
    expect(identityRetentionDays({ IDENTITY_HISTORY_RETENTION_DAYS: "30" })).toBe(30);
    expect(identityRetentionDays({ IDENTITY_HISTORY_RETENTION_DAYS: "1" })).toBe(1);
    expect(identityRetentionDays({ IDENTITY_HISTORY_RETENTION_DAYS: "3650" })).toBe(3650);
    for (const bad of ["0", "3651", "-5", "abc", "12.5", ""]) expect(identityRetentionDays({ IDENTITY_HISTORY_RETENTION_DAYS: bad })).toBe(90);
  });

  it("deletes only identity rows past the cutoff that are not case evidence, and audits it once", async () => {
    const { file, labels } = seededStore();
    const audit = vi.fn().mockResolvedValue(undefined);
    const removed = await purgeExpiredIdentityHistory({ now: NOW, days: 90, store: simulationRetentionStore(file), audit });
    expect(removed).toBe(1);
    expect(labels()).toEqual(["old-domain-osint", "old-identity-in-case", "recent-identity"]);
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0]?.[0]).toMatchObject({
      actorType: "system", action: "identity_history_purged", dataClassification: "internal_sensitive",
      metadata: { removed: 1, retentionDays: 90, cutoff: daysAgo(90) },
    });
  });

  it("writes no audit entry when nothing expired", async () => {
    const { file } = seededStore();
    const audit = vi.fn().mockResolvedValue(undefined);
    expect(await purgeExpiredIdentityHistory({ now: NOW, days: 365, store: simulationRetentionStore(file), audit })).toBe(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it("asks Supabase for identity rows without a case created before the cutoff", async () => {
    const calls: unknown[][] = [];
    const chain = {
      delete: (...args: unknown[]) => { calls.push(["delete", ...args]); return chain; },
      eq: (...args: unknown[]) => { calls.push(["eq", ...args]); return chain; },
      is: (...args: unknown[]) => { calls.push(["is", ...args]); return chain; },
      lt: (...args: unknown[]) => { calls.push(["lt", ...args]); return Promise.resolve({ count: 3, error: null }); },
    };
    const admin = { from: (table: string) => { calls.push(["from", table]); return chain; } };
    expect(await supabaseRetentionStore(admin as never).purgeBefore(daysAgo(90))).toBe(3);
    expect(calls).toEqual([
      ["from", "scan_jobs"], ["delete", { count: "exact" }], ["eq", "queue_name", "guardians-identity"],
      ["is", "incident_id", null], ["lt", "created_at", daysAgo(90)],
    ]);
  });
});
