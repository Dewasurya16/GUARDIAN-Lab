"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { IncidentStatusBadge, SeverityBadge } from "@/components/ui/badges";
import { EmptyStatePanel, ErrorStatePanel, LoadingSkeletonRows } from "@/components/ui/state-views";
import type { CaseRecord, CaseStatus } from "@/features/cases/types";
import { SCAN_MODULE_LABEL, formatScanTime } from "@/features/scan-history/labels";

const STATUS_FILTERS: Array<{ value: "" | CaseStatus; label: string }> = [
  { value: "", label: "Semua" },
  { value: "open", label: "Terbuka" },
  { value: "investigating", label: "Investigasi" },
  { value: "resolved", label: "Selesai" },
  { value: "false_positive", label: "False Positive" },
];

export function KasusClient({ initialStatus }: { initialStatus: "" | CaseStatus }) {
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<"" | CaseStatus>(initialStatus);
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef<AbortController | null>(null);

  const fetchCases = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (status) params.set("status", status);
      const response = await fetch(`/api/cases?${params.toString()}`, { cache: "no-store", signal: controller.signal });
      const body = (await response.json().catch(() => ({}))) as { data?: CaseRecord[]; error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Daftar kasus gagal dimuat. Coba lagi.");
      setCases(body.data ?? []);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Daftar kasus gagal dimuat. Coba lagi.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void fetchCases();
    return () => inFlight.current?.abort();
  }, [fetchCases]);

  function chooseStatus(next: "" | CaseStatus) {
    setStatus(next);
    router.replace(next ? `${pathname}?status=${next}` : pathname, { scroll: false });
  }

  return (
    <div className="space-y-5">
      <div className="border-b border-hairline pb-5">
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">Temuan per Indikator</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">Kasus</h1>
        <p className="mt-1 text-sm text-stone">
          Temuan berbahaya dari semua modul dikelompokkan per domain, IP, hash, atau host. Satu indikator punya satu kasus aktif.
        </p>
      </div>

      <div role="group" aria-label="Filter status kasus" className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((option) => (
          <button
            key={option.value || "all"}
            type="button"
            aria-pressed={status === option.value}
            onClick={() => chooseStatus(option.value)}
            className={`inline-flex min-h-11 items-center rounded-md border px-4 py-2 text-sm font-semibold transition ${
              status === option.value ? "btn-editorial-primary" : "btn-editorial-secondary"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSkeletonRows rows={4} label="Memuat daftar kasus..." />
      ) : error ? (
        <ErrorStatePanel title="Daftar kasus gagal dimuat" message={error} onRetry={() => void fetchCases()} />
      ) : cases.length === 0 ? (
        status ? (
          <EmptyStatePanel
            title="Tidak ada kasus dengan status ini"
            description="Pilih status lain atau tampilkan semua kasus."
            action={
              <button type="button" onClick={() => chooseStatus("")} className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-sm font-semibold">
                Tampilkan Semua Kasus
              </button>
            }
          />
        ) : (
          <EmptyStatePanel
            title="Belum ada kasus"
            description="Temuan berbahaya dari scan akan muncul di sini secara otomatis. Temuan lain bisa dijadikan kasus dari halaman Riwayat Scan."
            action={
              <Link href="/dashboard/riwayat" className="btn-editorial-primary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-sm font-semibold">
                Buka Riwayat Scan
              </Link>
            }
          />
        )
      ) : (
        <ul className="space-y-3">
          {cases.map((record) => (
            <li key={record.id}>
              <Link
                href={`/dashboard/kasus/${record.id}`}
                className="block rounded-lg border border-hairline bg-surface p-4 transition hover:border-terracotta"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-data text-xs font-bold text-terracotta">{record.code}</span>
                  <SeverityBadge severity={record.severity} />
                  <IncidentStatusBadge status={record.status} />
                </div>
                <p className="mt-2 text-sm font-bold break-words text-ink">{record.title}</p>
                <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone">
                  {record.indicator ? <span className="font-mono-data break-all">{record.indicator}</span> : null}
                  <span>{SCAN_MODULE_LABEL[record.sourceModule]}</span>
                  <span>Dibuka {formatScanTime(record.createdAt)}</span>
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
