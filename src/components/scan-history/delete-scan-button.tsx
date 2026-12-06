"use client";

import { useEffect, useRef, useState } from "react";
import { ButtonSpinner } from "@/components/ui/state-views";

const BASE =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";
const QUIET = `${BASE} border-hairline bg-surface text-stone hover:border-rose-400 hover:text-rose-300`;
const DANGER = `${BASE} border-rose-500/60 bg-rose-950 text-rose-300 hover:bg-rose-900`;

/**
 * Deletes one scan from history after an inline "Hapus? Ya / Batal" step. The server decides
 * whether the caller may delete it; this only reports what the server said.
 */
export function DeleteScanButton({
  jobId,
  label = "riwayat ini",
  onDeleted,
  disabledReason,
}: {
  jobId: string;
  /** What is being deleted, for the screen-reader label, e.g. the target URL. */
  label?: string;
  onDeleted: (jobId: string) => void;
  /** When set, the button is disabled and this explains why (e.g. the scan is case evidence). */
  disabledReason?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  function cancel() {
    setConfirming(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }

  async function remove() {
    setDeleting(true);
    setError(null);
    try {
      const response = await fetch(`/api/modules/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
      const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Riwayat gagal dihapus.");
      onDeleted(jobId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Riwayat gagal dihapus.");
      setConfirming(false);
    } finally {
      setDeleting(false);
    }
  }

  if (confirming || deleting) {
    return (
      <span
        role="group"
        aria-label={`Konfirmasi hapus ${label}`}
        className="inline-flex flex-wrap items-center gap-1.5"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !deleting) cancel();
        }}
      >
        <span className="text-xs text-stone">Hapus?</span>
        <button ref={confirmRef} type="button" className={DANGER} disabled={deleting} onClick={() => void remove()}>
          {deleting ? <ButtonSpinner className="h-3.5 w-3.5" /> : null}
          {deleting ? "Menghapus..." : "Ya, hapus"}
        </button>
        <button type="button" className={QUIET} disabled={deleting} onClick={cancel}>
          Batal
        </button>
      </span>
    );
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        ref={triggerRef}
        type="button"
        className={QUIET}
        disabled={Boolean(disabledReason)}
        title={disabledReason}
        aria-label={`Hapus ${label}`}
        onClick={() => setConfirming(true)}
      >
        Hapus
      </button>
      {error ? (
        <span role="alert" className="max-w-[16rem] text-xs text-rose-300">
          {error}
        </span>
      ) : null}
    </span>
  );
}
