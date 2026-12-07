import type { SupabaseClient } from "@supabase/supabase-js";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { deleteSimulationScanJobsWhere } from "@/features/soc-workspace/sim-store";
import type { CustomAuditInput } from "@/features/soc-workspace/types";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import type { Database } from "@/lib/db/database.types";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createChildLogger } from "@/lib/logger";

/**
 * Retention for identity OSINT history (review finding T5, UU PDP storage limitation). Results hold third
 * parties' personal data, so a search not attached to a case is deleted after IDENTITY_HISTORY_RETENTION_DAYS.
 * A search filed into a case (`incident_id` set) is evidence and is kept with the case. Other modules are untouched.
 */
export const IDENTITY_HISTORY_QUEUE = "guardians-identity";
export const DEFAULT_RETENTION_DAYS = 90;
const MIN_DAYS = 1;
const MAX_DAYS = 3650;
const DAY_MS = 86_400_000;
const PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;

const logger = createChildLogger({ component: "identity-retention" });

/** A whole number of days within 1–3650; anything else (including 0) keeps the default rather than guessing. */
export function identityRetentionDays(env: Record<string, string | undefined> = process.env): number {
  const raw = env.IDENTITY_HISTORY_RETENTION_DAYS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_RETENTION_DAYS;
  const days = Number(raw);
  return days >= MIN_DAYS && days <= MAX_DAYS ? days : DEFAULT_RETENTION_DAYS;
}

export interface IdentityRetentionStore {
  /** Deletes identity history rows without a case created before the cutoff; returns how many. */
  purgeBefore(cutoffIso: string): Promise<number>;
}

type AdminClient = Pick<SupabaseClient<Database>, "from">;

export function supabaseRetentionStore(admin: AdminClient = createSupabaseAdminClient()): IdentityRetentionStore {
  return {
    async purgeBefore(cutoffIso) {
      const { count, error } = await admin
        .from("scan_jobs")
        .delete({ count: "exact" })
        .eq("queue_name", IDENTITY_HISTORY_QUEUE)
        .is("incident_id", null)
        .lt("created_at", cutoffIso);
      if (error) throw new Error(`Retensi riwayat identitas gagal: ${error.message}`);
      return count ?? 0;
    },
  };
}

export function simulationRetentionStore(storeFilePath?: string): IdentityRetentionStore {
  return {
    async purgeBefore(cutoffIso) {
      return deleteSimulationScanJobsWhere(
        (job) => job.queue_name === IDENTITY_HISTORY_QUEUE && !job.incident_id && job.created_at < cutoffIso,
        storeFilePath,
      );
    },
  };
}

export async function purgeExpiredIdentityHistory({
  now = new Date(),
  days = identityRetentionDays(),
  store = isSupabaseConfigured() ? supabaseRetentionStore() : simulationRetentionStore(),
  audit = (entry) => getSocWorkspaceRepository().appendAuditLog(entry).then(() => undefined),
}: {
  now?: Date;
  days?: number;
  store?: IdentityRetentionStore;
  audit?: (entry: CustomAuditInput) => Promise<void>;
} = {}): Promise<number> {
  const cutoff = new Date(now.getTime() - days * DAY_MS).toISOString();
  const removed = await store.purgeBefore(cutoff);
  if (removed > 0) {
    await audit({
      actorId: null, actorType: "system", action: "identity_history_purged", resourceType: "scan_jobs", resourceId: null,
      dataClassification: "internal_sensitive", metadata: { removed, retentionDays: days, cutoff },
    });
  }
  return removed;
}

let scheduled = false;

/** Purges once at server start, then every 6 hours. Failures are logged and retried on the next run. */
export function startRetentionSchedule(): void {
  if (scheduled) return;
  scheduled = true;
  const run = () => {
    purgeExpiredIdentityHistory()
      .then((removed) => { if (removed > 0) logger.info({ removed }, "Expired identity OSINT history deleted"); })
      .catch((error: unknown) => logger.warn({ errorMessage: error instanceof Error ? error.message : String(error) }, "Identity history retention run failed"));
  };
  run();
  setInterval(run, PURGE_INTERVAL_MS).unref();
}
