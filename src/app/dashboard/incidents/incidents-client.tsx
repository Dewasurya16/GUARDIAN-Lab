"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ClassificationBadge,
  IncidentStatusBadge,
  SeverityBadge,
} from "@/components/ui/badges";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import type { IncidentRecord } from "@/features/soc-workspace/types";
import type {
  DataClassification,
  IncidentSeverity,
  IncidentStatus,
  SecurityModule,
} from "@/lib/schemas/security";

export function IncidentsClient() {
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>("");
  const [classificationFilter, setClassificationFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<IncidentSeverity>("medium");
  const [dataClassification, setDataClassification] =
    useState<DataClassification>("internal_sensitive");
  const [sourceModule, setSourceModule] = useState<SecurityModule>("osint_phishing");

  const fetchIncidents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (classificationFilter) params.set("classification", classificationFilter);
      if (searchQuery.trim()) params.set("search", searchQuery.trim());

      const response = await fetch(`/api/incidents?${params.toString()}`, {
        cache: "no-store",
      });
      const body = (await response.json()) as {
        data?: IncidentRecord[];
        error?: { message?: string };
      };

      if (!response.ok) {
        throw new Error(body.error?.message ?? "Gagal mengambil daftar insiden.");
      }
      setIncidents(body.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi gangguan memuat insiden.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, classificationFilter, searchQuery]);

  useEffect(() => {
    void fetchIncidents();
  }, [fetchIncidents]);

  useEffect(() => {
    if (!modalOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setModalOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalOpen]);

  async function handleCreateIncident(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/incidents", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          severity,
          dataClassification,
          sourceModule,
        }),
      });

      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setFormError(body.error?.message ?? "Gagal membuat insiden baru.");
        return;
      }

      setTitle("");
      setDescription("");
      setSeverity("medium");
      setDataClassification("internal_sensitive");
      setSourceModule("osint_phishing");
      setModalOpen(false);
      await fetchIncidents();
    } catch {
      setFormError("Koneksi terputus saat menyimpan insiden.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-teal-400 uppercase">
            Incident Queue
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
            Insiden Keamanan
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Kelola laporan insiden SOC, klasifikasi kedaulatan data, dan status penanganan.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setModalOpen(true);
          }}
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-teal-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300"
        >
          Buat Insiden Baru
        </button>
      </div>

      {/* Dark Tactical Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-800 bg-[#0b1220]/90 p-4 backdrop-blur-md sm:grid-cols-3">
        <div>
          <label
            htmlFor="filter-inc-search"
            className="block text-xs font-semibold text-slate-300"
          >
            Cari Kode atau Judul
          </label>
          <input
            id="filter-inc-search"
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Contoh: INC-2026 atau phishing"
            className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
          />
        </div>

        <div>
          <label
            htmlFor="filter-inc-status"
            className="block text-xs font-semibold text-slate-300"
          >
            Status Insiden
          </label>
          <select
            id="filter-inc-status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as IncidentStatus | "")}
            className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
          >
            <option value="">Semua Status</option>
            <option value="open">Terbuka</option>
            <option value="triaging">Triage</option>
            <option value="investigating">Investigasi</option>
            <option value="awaiting_approval">Menunggu Persetujuan</option>
            <option value="contained">Terkendali</option>
            <option value="resolved">Selesai</option>
            <option value="false_positive">False Positive</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-inc-class"
            className="block text-xs font-semibold text-slate-300"
          >
            Klasifikasi Data
          </label>
          <select
            id="filter-inc-class"
            value={classificationFilter}
            onChange={(event) => setClassificationFilter(event.target.value)}
            className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
          >
            <option value="">Semua Klasifikasi</option>
            <option value="internal_sensitive">Internal Sensitif (Ollama)</option>
            <option value="public_ioc">Publik IOC</option>
          </select>
        </div>
      </div>

      {/* Data Views */}
      {loading ? (
        <LoadingSkeletonRows rows={4} label="Memuat daftar insiden keamanan..." />
      ) : error ? (
        <ErrorStatePanel
          title="Gagal memuat daftar insiden"
          message={error}
          onRetry={() => void fetchIncidents()}
        />
      ) : incidents.length === 0 ? (
        <EmptyStatePanel
          title="Tidak ada insiden yang cocok"
          description="Belum ada insiden pada filter yang dipilih. Anda dapat membuat laporan insiden baru."
          action={
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex min-h-11 items-center rounded-lg bg-teal-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-teal-400"
            >
              Buat Insiden Pertama
            </button>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0b1220]/90 backdrop-blur-md">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-[#060b16] text-xs font-semibold text-slate-400 uppercase">
                <th className="px-4 py-3">Kode</th>
                <th className="px-4 py-3">Insiden &amp; Modul</th>
                <th className="px-4 py-3">Keparahan</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Klasifikasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {incidents.map((item) => (
                <tr key={item.id} className="transition hover:bg-slate-800/40">
                  <td className="font-mono-data px-4 py-3.5 align-top text-xs font-bold whitespace-nowrap text-teal-300">
                    <Link
                      href={`/dashboard/incidents/${item.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {item.code}
                    </Link>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <Link
                      href={`/dashboard/incidents/${item.id}`}
                      className="font-semibold text-white transition hover:text-teal-300"
                    >
                      {item.title}
                    </Link>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-400">
                      {item.description}
                    </p>
                    <p className="font-mono-data mt-1 text-[11px] text-slate-500">
                      Modul: {item.sourceModule}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 align-top whitespace-nowrap">
                    <SeverityBadge severity={item.severity} />
                  </td>
                  <td className="px-4 py-3.5 align-top whitespace-nowrap">
                    <IncidentStatusBadge status={item.status} />
                  </td>
                  <td className="px-4 py-3.5 align-top whitespace-nowrap">
                    <ClassificationBadge classification={item.dataClassification} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Dark Tactical Create Incident Modal (Escape-closable) */}
      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-incident-heading"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0b1220] p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="create-incident-heading"
                className="text-lg font-bold text-white"
              >
                Buat Insiden Baru
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup dialog buat insiden"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-sm font-semibold text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={handleCreateIncident} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="inc-title"
                  className="block text-sm font-semibold text-slate-200"
                >
                  Judul Insiden
                </label>
                <input
                  id="inc-title"
                  type="text"
                  required
                  minLength={5}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Contoh: Dugaan email phishing targeting bidang keuangan"
                  className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
                />
              </div>

              <div>
                <label
                  htmlFor="inc-desc"
                  className="block text-sm font-semibold text-slate-200"
                >
                  Deskripsi &amp; Kronologi Singkat
                </label>
                <textarea
                  id="inc-desc"
                  required
                  minLength={5}
                  rows={3}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Jelaskan indikator awal, sumber laporan, dan aset terdampak"
                  className="mt-1 block w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="inc-severity"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Keparahan
                  </label>
                  <select
                    id="inc-severity"
                    value={severity}
                    onChange={(event) => setSeverity(event.target.value as IncidentSeverity)}
                    className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-2.5 py-2 text-sm text-white"
                  >
                    <option value="low">Rendah</option>
                    <option value="medium">Sedang</option>
                    <option value="high">Tinggi</option>
                    <option value="critical">Kritis</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="inc-classification"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Klasifikasi
                  </label>
                  <select
                    id="inc-classification"
                    value={dataClassification}
                    onChange={(event) =>
                      setDataClassification(event.target.value as DataClassification)
                    }
                    className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-2.5 py-2 text-sm text-white"
                  >
                    <option value="internal_sensitive">Internal Sensitif</option>
                    <option value="public_ioc">Publik IOC</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="inc-module"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Modul Sumber
                  </label>
                  <select
                    id="inc-module"
                    value={sourceModule}
                    onChange={(event) =>
                      setSourceModule(event.target.value as SecurityModule)
                    }
                    className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-2.5 py-2 text-sm text-white"
                  >
                    <option value="osint_phishing">OSINT &amp; Phishing</option>
                    <option value="malware_scan">Malware Scan</option>
                    <option value="web_security">Web Security</option>
                    <option value="os_hardening">OS Hardening Audit</option>
                  </select>
                </div>
              </div>

              {formError ? (
                <p
                  role="alert"
                  className="rounded-md border border-red-500/50 bg-red-950/60 px-3 py-2 text-sm text-red-200"
                >
                  {formError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-11 items-center rounded-lg bg-teal-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-60"
                >
                  {submitting ? "Menyimpan..." : "Simpan Insiden"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
