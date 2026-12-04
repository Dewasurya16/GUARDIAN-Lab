"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApprovalStatusBadge, SeverityBadge } from "@/components/ui/badges";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import type { ApprovalRecord } from "@/features/soc-workspace/types";

type TabMode = "pending" | "history";

interface DecisionDialogState {
  approval: ApprovalRecord;
  decision: "approved" | "rejected";
}

export function ApprovalsClient() {
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabMode>("pending");

  const [dialog, setDialog] = useState<DecisionDialogState | null>(null);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const fetchApprovals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/approvals", { cache: "no-store" });
      const body = (await response.json()) as {
        data?: ApprovalRecord[];
        error?: { message?: string };
      };
      if (!response.ok) {
        throw new Error(body.error?.message ?? "Gagal memuat daftar persetujuan HITL.");
      }
      setApprovals(body.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan memuat persetujuan.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchApprovals();
  }, [fetchApprovals]);

  useEffect(() => {
    if (!dialog) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDialog(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dialog]);

  async function handleConfirmDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog) return;

    if (reason.trim().length < 5) {
      setDialogError("Alasan keputusan wajib diisi minimal 5 karakter.");
      return;
    }

    setDialogError(null);
    setSubmitting(true);

    try {
      const response = await fetch(`/api/approvals/${dialog.approval.id}/decide`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          decision: dialog.decision,
          decisionReason: reason.trim(),
        }),
      });

      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setDialogError(
          body.error?.message ??
            (response.status === 409
              ? "Permintaan ini sudah diputuskan oleh analis lain."
              : "Gagal menyimpan keputusan HITL."),
        );
        if (response.status === 409) {
          await fetchApprovals();
        }
        return;
      }

      setBannerMessage(
        dialog.decision === "approved"
          ? `Aksi ${dialog.approval.actionType} berhasil disetujui dan dicatat pada log audit.`
          : `Aksi ${dialog.approval.actionType} berhasil ditolak dan dicatat pada log audit.`,
      );
      setDialog(null);
      setReason("");
      await fetchApprovals();
    } catch {
      setDialogError("Koneksi terputus saat mengirim keputusan.");
    } finally {
      setSubmitting(false);
    }
  }

  const pendingList = approvals.filter((item) => item.status === "pending");
  const historyList = approvals.filter((item) => item.status !== "pending");
  const visibleList = activeTab === "pending" ? pendingList : historyList;

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-amber-400 uppercase">
          Human-in-the-Loop Gate
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
          Persetujuan Human-in-the-Loop (HITL)
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Setiap aksi berisiko tinggi (active scan, karantina, atau blokir) memerlukan keputusan
          beralasan dari analis terverifikasi secara atomik dan idempoten.
        </p>
      </div>

      {bannerMessage ? (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/45 bg-emerald-950/60 px-4 py-3 text-sm font-medium text-emerald-200 backdrop-blur-md"
        >
          {bannerMessage}
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "pending"}
          onClick={() => setActiveTab("pending")}
          className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
            activeTab === "pending"
              ? "bg-teal-500 text-slate-950"
              : "border border-slate-700 bg-[#0b1220] text-slate-300 hover:border-slate-500 hover:text-white"
          }`}
        >
          <span>Menunggu Keputusan</span>
          <span className="tabular-nums rounded bg-amber-950/80 px-1.5 py-0.5 text-xs font-bold text-amber-300">
            {pendingList.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "history"}
          onClick={() => setActiveTab("history")}
          className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
            activeTab === "history"
              ? "bg-teal-500 text-slate-950"
              : "border border-slate-700 bg-[#0b1220] text-slate-300 hover:border-slate-500 hover:text-white"
          }`}
        >
          <span>Riwayat Selesai</span>
          <span className="tabular-nums rounded bg-slate-800 px-1.5 py-0.5 text-xs font-bold text-slate-200">
            {historyList.length}
          </span>
        </button>
      </div>

      {loading ? (
        <LoadingSkeletonRows rows={3} label="Memuat antrean persetujuan HITL..." />
      ) : error ? (
        <ErrorStatePanel
          title="Gagal memuat persetujuan HITL"
          message={error}
          onRetry={() => void fetchApprovals()}
        />
      ) : visibleList.length === 0 ? (
        <EmptyStatePanel
          title={
            activeTab === "pending"
              ? "Tidak ada permintaan yang menunggu persetujuan"
              : "Belum ada riwayat keputusan HITL"
          }
          description={
            activeTab === "pending"
              ? "Seluruh aksi aktif berisiko tinggi saat ini sudah selesai ditinjau."
              : "Keputusan yang telah disetujui atau ditolak akan tampil di sini."
          }
        />
      ) : (
        <div className="space-y-4">
          {visibleList.map((item) => {
            const isPending = item.status === "pending";
            return (
              <article
                key={item.id}
                className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-data rounded-md border border-slate-700 bg-[#060b16] px-2.5 py-0.5 text-xs font-bold text-teal-300">
                      {item.actionType}
                    </span>
                    {item.incidentCode ? (
                      <span className="font-mono-data text-xs font-semibold text-slate-400">
                        {item.incidentCode}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <SeverityBadge severity={item.riskLevel} />
                    <ApprovalStatusBadge status={item.status} />
                  </div>
                </div>

                <p className="mt-2.5 text-sm font-semibold text-white">
                  {item.actionSummary}
                </p>
                <p className="font-mono-data mt-1 text-xs text-slate-400">
                  Target: {item.targetResource}
                </p>

                {item.decisionReason ? (
                  <div className="mt-3 rounded-lg border border-slate-800 bg-[#060b16] px-3 py-2 text-xs text-slate-300">
                    <strong className="text-slate-100">Alasan Keputusan:</strong>{" "}
                    {item.decisionReason}
                  </div>
                ) : null}

                <div data-assistant="off" className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!isPending}
                    onClick={() => {
                      setDialogError(null);
                      setReason("");
                      setDialog({ approval: item, decision: "approved" });
                    }}
                    className="inline-flex min-h-11 items-center rounded-lg bg-teal-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                  >
                    Setujui Eksekusi
                  </button>
                  <button
                    type="button"
                    disabled={!isPending}
                    onClick={() => {
                      setDialogError(null);
                      setReason("");
                      setDialog({ approval: item, decision: "rejected" });
                    }}
                    className="inline-flex min-h-11 items-center rounded-lg border border-red-500/50 bg-red-950/50 px-4 py-2 text-sm font-semibold text-red-200 transition hover:bg-red-900/70 disabled:cursor-not-allowed disabled:border-slate-800 disabled:bg-slate-900 disabled:text-slate-600"
                  >
                    Tolak Permintaan
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Dark Decision Confirmation Modal (Escape-closable) */}
      {dialog ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          data-assistant="off"
          aria-modal="true"
          aria-labelledby="hitl-dialog-heading"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0b1220] p-6 shadow-2xl">
            <h2 id="hitl-dialog-heading" className="text-lg font-bold text-white">
              {dialog.decision === "approved"
                ? "Konfirmasi Persetujuan Eksekusi"
                : "Konfirmasi Penolakan Aksi"}
            </h2>
            <p className="mt-1.5 text-sm text-slate-300">
              Aksi:{" "}
              <strong className="font-mono-data text-teal-300">
                {dialog.approval.actionType}
              </strong>{" "}
              pada target{" "}
              <strong className="font-mono-data text-white">
                {dialog.approval.targetResource}
              </strong>
              .
            </p>

            <form onSubmit={handleConfirmDecision} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="hitl-reason"
                  className="block text-sm font-semibold text-slate-200"
                >
                  Alasan Keputusan (Wajib untuk Audit Trail)
                </label>
                <textarea
                  id="hitl-reason"
                  required
                  minLength={5}
                  rows={3}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Tuliskan dasar verifikasi analis (minimal 5 karakter)"
                  className="mt-1 block w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
                />
              </div>

              {dialogError ? (
                <p
                  role="alert"
                  className="rounded-md border border-red-500/50 bg-red-950/60 px-3 py-2 text-sm text-red-200"
                >
                  {dialogError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-60 ${
                    dialog.decision === "approved"
                      ? "bg-teal-500 text-slate-950 hover:bg-teal-400"
                      : "bg-red-600 text-white hover:bg-red-500"
                  }`}
                >
                  {submitting
                    ? "Memproses..."
                    : dialog.decision === "approved"
                      ? "Konfirmasi Setujui"
                      : "Konfirmasi Tolak"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
