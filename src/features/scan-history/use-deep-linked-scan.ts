"use client";

import { useEffect, useRef, useState } from "react";
import { readScanIdFromSearch } from "@/features/scan-history/routes";
import type { ScanSummary } from "@/features/scan-history/summarize";

export interface LoadedScanJob {
  id: string;
  incident_id: string | null;
  queue_name: string;
  bullmq_job_id: string | null;
  module: string;
  status: string;
  payload: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  created_at: string;
  completed_at: string | null;
  caseId: string | null;
  caseCode: string | null;
  summary: ScanSummary;
}

/**
 * When a feature workspace is opened with `?scan=<uuid>` (for example by clicking an item
 * on `/dashboard/riwayat`), loads that scan record once and hands it to the workspace.
 */
export function useDeepLinkedScan(onLoaded: (job: LoadedScanJob) => void): {
  loadingDeepLink: boolean;
  deepLinkError: string | null;
  openedFromHistory: boolean;
} {
  const [loadingDeepLink, setLoadingDeepLink] = useState(false);
  const [deepLinkError, setDeepLinkError] = useState<string | null>(null);
  const [openedFromHistory, setOpenedFromHistory] = useState(false);
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  useEffect(() => {
    const scanId = readScanIdFromSearch(window.location.search);
    if (!scanId) return;

    const controller = new AbortController();
    setLoadingDeepLink(true);
    setDeepLinkError(null);

    void fetch(`/api/modules/jobs/${encodeURIComponent(scanId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as {
          data?: LoadedScanJob;
          error?: { message?: string };
        };
        if (!response.ok || !body.data) {
          throw new Error(
            body.error?.message ?? "Riwayat scan yang dipilih tidak ditemukan.",
          );
        }
        onLoadedRef.current(body.data);
        setOpenedFromHistory(true);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setDeepLinkError(
          err instanceof Error
            ? err.message
            : "Gagal memuat riwayat scan yang dipilih.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDeepLink(false);
      });

    return () => controller.abort();
  }, []);

  return { loadingDeepLink, deepLinkError, openedFromHistory };
}
