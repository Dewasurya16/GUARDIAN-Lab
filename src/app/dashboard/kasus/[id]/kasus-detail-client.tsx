"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { AskDianButton } from "@/components/assistant/ask-dian-button";
import { IncidentStatusBadge, SeverityBadge } from "@/components/ui/badges";
import {
  ButtonSpinner,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import type {
  CaseRecord,
  CaseStatus,
  CaseTimelineItem,
} from "@/features/cases/types";
import { caseSpoken } from "@/features/assistant/dian-speech";
import {
  SCAN_MODULE_LABEL,
  VERDICT_LABEL,
  formatScanTime,
} from "@/features/scan-history/labels";

interface CaseDetail {
  case: CaseRecord;
  timeline: CaseTimelineItem[];
  allowedNext: CaseStatus[];
}

const ACTION_LABEL: Record<CaseStatus, string> = {
  open: "Buka Kembali",
  investigating: "Mulai Investigasi",
  resolved: "Tandai Selesai",
  false_positive: "Tandai False Positive",
};

const STATUS_TEXT: Record<string, string> = {
  open: "Terbuka",
  investigating: "Investigasi",
  resolved: "Selesai",
  false_positive: "False Positive",
};

const needsNote = (status: CaseStatus) =>
  status === "resolved" || status === "false_positive";

type LoadState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "missing" }
  | { kind: "ready"; detail: CaseDetail };

function TimelineEntry({ item }: { item: CaseTimelineItem }) {
  if (item.kind === "scan" && item.summary) {
    return (
      <>
        <p className="text-sm font-semibold break-words text-ink">
          Scan {SCAN_MODULE_LABEL[item.summary.module]}: {item.summary.title}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-stone">
          <SeverityBadge severity={item.summary.severity} />
          <span>{VERDICT_LABEL[item.summary.verdict]}</span>
          <span className="font-mono-data break-all">
            {item.summary.target}
          </span>
        </div>
      </>
    );
  }
  if (item.kind === "status") {
    return (
      <>
        <p className="text-sm font-semibold text-ink">
          Status diubah ke{" "}
          {item.status
            ? (STATUS_TEXT[item.status] ?? item.status)
            : "status lain"}
        </p>
        {item.note ? (
          <p className="mt-1 rounded-md border border-hairline bg-canvas px-3 py-2 text-sm break-words text-ink">
            {item.note}
          </p>
        ) : null}
      </>
    );
  }
  return (
    <p className="text-sm font-semibold text-ink">
      Kasus dibuat {item.actorId ? "oleh analis" : "otomatis dari temuan scan"}
    </p>
  );
}

export function KasusDetailClient({ caseId }: { caseId: string }) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [pending, setPending] = useState<CaseStatus | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [noteTarget, setNoteTarget] = useState<CaseStatus | null>(null);
  const [note, setNote] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}`, {
        cache: "no-store",
      });
      if (response.status === 404) return setState({ kind: "missing" });
      const body = (await response.json().catch(() => ({}))) as {
        data?: CaseDetail;
        error?: { message?: string };
      };
      if (!response.ok || !body.data)
        throw new Error(
          body.error?.message ?? "Kasus gagal dimuat. Coba lagi.",
        );
      setState({ kind: "ready", detail: body.data });
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof Error ? err.message : "Kasus gagal dimuat. Coba lagi.",
      });
    }
  }, [caseId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function changeStatus(next: CaseStatus, closingNote: string | null) {
    setPending(next);
    setActionError(null);
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: next, note: closingNote }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!response.ok)
        throw new Error(
          body.error?.message ?? "Status kasus gagal diubah. Coba lagi.",
        );
      dialogRef.current?.close();
      await load();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Status kasus gagal diubah. Coba lagi.",
      );
    } finally {
      setPending(null);
    }
  }

  function startAction(next: CaseStatus) {
    if (!needsNote(next)) return void changeStatus(next, null);
    setNoteTarget(next);
    setNote("");
    setActionError(null);
    dialogRef.current?.showModal();
  }

  function submitNote(event: FormEvent) {
    event.preventDefault();
    if (noteTarget) void changeStatus(noteTarget, note.trim());
  }

  const backLink = (
    <Link
      href="/dashboard/kasus"
      className="font-mono-data inline-flex min-h-11 items-center text-xs font-semibold text-terracotta"
    >
      &larr; Kembali ke Daftar Kasus
    </Link>
  );

  if (state.kind === "loading")
    return (
      <div className="space-y-4">
        {backLink}
        <LoadingSkeletonRows rows={4} label="Memuat kasus..." />
      </div>
    );
  if (state.kind === "error")
    return (
      <div className="space-y-4">
        {backLink}
        <ErrorStatePanel
          title="Kasus gagal dimuat"
          message={state.message}
          onRetry={() => void load()}
        />
      </div>
    );
  if (state.kind === "missing") {
    return (
      <div className="space-y-4">
        {backLink}
        <div className="rounded-lg border border-dashed border-hairline bg-surface px-6 py-10 text-center">
          <h1 className="text-base font-semibold text-ink">
            Kasus tidak ditemukan
          </h1>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-stone">
            Kasus ini tidak ada atau tautannya salah.
          </p>
        </div>
      </div>
    );
  }

  const { case: record, timeline, allowedNext } = state.detail;
  const noteValid = note.trim().length >= 3;

  return (
    <div className="space-y-5">
      {backLink}

      <div className="border-b border-hairline pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono-data text-xs font-bold text-terracotta">
            {record.code}
          </span>
          <SeverityBadge severity={record.severity} />
          <IncidentStatusBadge status={record.status} />
          <AskDianButton text={() => caseSpoken(record)} className="ml-auto" />
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight break-words text-ink">
          {record.title}
        </h1>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-stone">Indikator</dt>
            <dd className="font-mono-data break-all text-ink">
              {record.indicator ?? "Tanpa indikator"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-stone">Modul asal</dt>
            <dd className="text-ink">
              {SCAN_MODULE_LABEL[record.sourceModule]}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-stone">
              {record.resolvedAt ? "Ditutup" : "Dibuka"}
            </dt>
            <dd className="font-mono-data text-ink">
              {formatScanTime(record.resolvedAt ?? record.createdAt)}
            </dd>
          </div>
        </dl>
      </div>

      {allowedNext.length > 0 ? (
        <section
          aria-label="Ubah status kasus"
          className="flex flex-wrap gap-2"
        >
          {allowedNext.map((next) => (
            <button
              key={next}
              type="button"
              disabled={pending !== null}
              onClick={() => startAction(next)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                next === "investigating"
                  ? "btn-editorial-primary"
                  : "btn-editorial-secondary"
              }`}
            >
              {pending === next && !needsNote(next) ? <ButtonSpinner /> : null}
              {ACTION_LABEL[next]}
            </button>
          ))}
        </section>
      ) : (
        <p className="text-sm text-stone">
          Kasus ini sudah ditutup. Temuan baru untuk indikator yang sama akan
          membuka kasus baru.
        </p>
      )}

      {actionError && !noteTarget ? (
        <p
          role="alert"
          className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-text)]"
        >
          {actionError}
        </p>
      ) : null}

      <section
        aria-labelledby="timeline-heading"
        className="rounded-lg border border-hairline bg-surface p-5"
      >
        <h2 id="timeline-heading" className="text-base font-bold text-ink">
          Timeline
        </h2>
        {timeline.length === 0 ? (
          <p className="mt-3 text-sm text-stone">
            Belum ada kejadian tercatat untuk kasus ini.
          </p>
        ) : (
          <ol className="mt-4 space-y-4 border-l border-hairline pl-4">
            {timeline.map((item, index) => (
              <li key={`${item.kind}-${item.at}-${index}`} className="relative">
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 -left-[21px] h-2 w-2 rounded-full bg-[var(--accent-primary)]"
                />
                <p className="font-mono-data text-[11px] text-stone">
                  {formatScanTime(item.at)}
                </p>
                <div className="mt-0.5">
                  <TimelineEntry item={item} />
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <dialog
        ref={dialogRef}
        aria-labelledby="note-dialog-title"
        onClose={() => setNoteTarget(null)}
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-hairline bg-surface p-0 text-ink backdrop:bg-black/50"
      >
        <form onSubmit={submitNote} className="space-y-4 p-5">
          <h2 id="note-dialog-title" className="text-lg font-bold">
            {noteTarget ? ACTION_LABEL[noteTarget] : "Tutup Kasus"}
          </h2>
          <div>
            <label htmlFor="case-note" className="block text-xs font-semibold">
              Catatan penutupan (wajib, 3 sampai 500 karakter)
            </label>
            <textarea
              id="case-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={500}
              rows={4}
              required
              autoFocus
              className="mt-1 block w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink"
            />
            <p className="font-mono-data mt-1 text-right text-[11px] text-stone">
              {note.length}/500
            </p>
          </div>
          {actionError && noteTarget ? (
            <p
              role="alert"
              className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-text)]"
            >
              {actionError}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-sm font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!noteValid || pending !== null}
              className="btn-editorial-primary inline-flex min-h-11 items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending ? <ButtonSpinner /> : null}
              Simpan Status
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
