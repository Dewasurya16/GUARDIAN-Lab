"use client";

import Link from "next/link";
import { ButtonSpinner, ErrorStatePanel } from "@/components/ui/state-views";

export function DeepLinkScanNotice({
  loading,
  error,
  notice,
}: {
  loading: boolean;
  error: string | null;
  notice?: string | null;
}) {
  if (loading) {
    return (
      <div
        role="status"
        className="flex items-center gap-2.5 rounded-lg border border-hairline bg-surface px-4 py-3 text-xs font-semibold text-ink"
      >
        <ButtonSpinner />
        <span>Memuat hasil riwayat scan yang dipilih...</span>
      </div>
    );
  }

  if (error) {
    return (
      <ErrorStatePanel
        title="Riwayat scan tidak dapat dibuka"
        message={error}
      />
    );
  }

  if (notice) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] px-4 py-3 text-xs text-[var(--accent-tint-text)]"
      >
        <span className="font-medium">{notice}</span>
        <Link
          href="/dashboard/riwayat"
          className="font-mono-data inline-flex min-h-9 items-center font-bold underline underline-offset-2"
        >
          &larr; Kembali ke Riwayat Scan
        </Link>
      </div>
    );
  }

  return null;
}
