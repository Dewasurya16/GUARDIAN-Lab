import { getCasesRepository } from "@/features/cases/repository";
import { deleteSimulationScanJob, readSimulationState } from "@/features/soc-workspace/sim-store";
import { scopeAllows, type AccessScope } from "@/lib/auth/access";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

export interface StoredScan {
  id: string;
  requestedBy: string | null;
  caseId: string | null;
  module: string;
}

export interface ScanDeletionStore {
  find(id: string): Promise<StoredScan | null>;
  remove(id: string): Promise<void>;
  caseCode(caseId: string): Promise<string | null>;
}

export type DeleteScanResult =
  | { ok: true; scan: StoredScan }
  | { ok: false; status: 404; code: "SCAN_NOT_FOUND"; message: string }
  | { ok: false; status: 409; code: "SCAN_IN_CASE"; message: string; caseId: string };

/**
 * Deletes one scan from history. Analysts may only delete their own scans and anyone else's
 * answers as not found, so ids cannot be probed. A scan filed into a case is evidence for that
 * case's timeline and is kept; close or review the case instead.
 */
export async function deleteScan(id: string, scope: AccessScope, store: ScanDeletionStore = defaultScanDeletionStore()): Promise<DeleteScanResult> {
  const scan = await store.find(id);
  if (!scan || !scopeAllows(scope, scan.requestedBy)) {
    return { ok: false, status: 404, code: "SCAN_NOT_FOUND", message: "Riwayat scan tidak ditemukan." };
  }
  if (scan.caseId) {
    const code = await store.caseCode(scan.caseId);
    return {
      ok: false,
      status: 409,
      code: "SCAN_IN_CASE",
      caseId: scan.caseId,
      message: `Scan ini menjadi bukti kasus ${code ?? "aktif"}, jadi tidak bisa dihapus dari riwayat.`,
    };
  }
  await store.remove(scan.id);
  return { ok: true, scan };
}

// The admin client is required: RLS gives analysts no DELETE on scan_jobs, and deleteScan has
// already checked ownership before remove runs.
function supabaseStore(): ScanDeletionStore {
  const admin = createSupabaseAdminClient();
  return {
    async find(id) {
      const { data, error } = await admin.from("scan_jobs").select("id, requested_by, incident_id, module").eq("id", id).maybeSingle();
      if (error) throw new Error(`Gagal membaca scan: ${error.message}`);
      return data ? { id: data.id, requestedBy: data.requested_by, caseId: data.incident_id, module: data.module } : null;
    },
    async remove(id) {
      const { error } = await admin.from("scan_jobs").delete().eq("id", id);
      if (error) throw new Error(`Gagal menghapus scan: ${error.message}`);
    },
    async caseCode(caseId) {
      return (await getCasesRepository().codesByIds([caseId]))[caseId] ?? null;
    },
  };
}

function simulationStore(): ScanDeletionStore {
  return {
    async find(id) {
      const job = (readSimulationState().scanJobs ?? []).find((item) => item.id === id);
      return job ? { id: job.id, requestedBy: job.requested_by ?? null, caseId: job.incident_id ?? null, module: job.module } : null;
    },
    async remove(id) {
      deleteSimulationScanJob(id);
    },
    async caseCode(caseId) {
      return (await getCasesRepository().codesByIds([caseId]))[caseId] ?? null;
    },
  };
}

export function defaultScanDeletionStore(): ScanDeletionStore {
  return isSupabaseConfigured() ? supabaseStore() : simulationStore();
}
