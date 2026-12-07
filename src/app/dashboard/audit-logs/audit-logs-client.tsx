"use client";

import { useCallback, useEffect, useState } from "react";
import { UserScopeFilter } from "@/components/access/user-scope-filter";
import { ClassificationBadge } from "@/components/ui/badges";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import { auditActionLabel } from "@/features/soc-workspace/audit-action-label";
import type { AuditLogRecord } from "@/features/soc-workspace/types";

export function AuditLogsClient({ isAdmin, initialUser }: { isAdmin: boolean; initialUser: string }) {
  const [userFilter, setUserFilter] = useState(initialUser);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [classificationFilter, setClassificationFilter] = useState("");
  const [actorTypeFilter, setActorTypeFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (classificationFilter) params.set("classification", classificationFilter);
      if (actorTypeFilter) params.set("actorType", actorTypeFilter);
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      if (isAdmin && userFilter) params.set("user", userFilter);

      const response = await fetch(`/api/audit-logs?${params.toString()}`, {
        cache: "no-store",
      });
      const body = (await response.json()) as {
        data?: AuditLogRecord[];
        error?: { message?: string };
      };
      if (!response.ok) {
        throw new Error(body.error?.message ?? "Gagal memuat log audit.");
      }
      setLogs(body.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan memuat log audit.");
    } finally {
      setLoading(false);
    }
  }, [classificationFilter, actorTypeFilter, searchQuery, isAdmin, userFilter]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-teal-400 uppercase">
          Immutable Trail
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
          Log Audit (Read-Only)
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Catatan kronologis append-only aksi analis, pemanggilan tool AI, dan perutean model
          AI. Penulisan dikunci eksklusif di sisi server.
        </p>
        <div className="mt-3 max-w-md">
          <UserScopeFilter isAdmin={isAdmin} value={userFilter} onChange={setUserFilter} subject="log audit" />
        </div>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-800 bg-[#0b1220]/90 p-4 backdrop-blur-md sm:grid-cols-3">
        <div>
          <label
            htmlFor="audit-search"
            className="block text-xs font-semibold text-slate-300"
          >
            Cari Aksi atau Provider Model
          </label>
          <input
            id="audit-search"
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Contoh: mcp_tool_call, ollama, osint"
            className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
          />
        </div>

        <div>
          <label
            htmlFor="audit-classification"
            className="block text-xs font-semibold text-slate-300"
          >
            Klasifikasi Data
          </label>
          <select
            id="audit-classification"
            value={classificationFilter}
            onChange={(event) => setClassificationFilter(event.target.value)}
            className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
          >
            <option value="">Semua Klasifikasi</option>
            <option value="internal_sensitive">Internal Sensitif</option>
            <option value="public_ioc">Publik IOC</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="audit-actor"
            className="block text-xs font-semibold text-slate-300"
          >
            Tipe Aktor
          </label>
          <select
            id="audit-actor"
            value={actorTypeFilter}
            onChange={(event) => setActorTypeFilter(event.target.value)}
            className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
          >
            <option value="">Semua Aktor</option>
            <option value="user">User (Analis)</option>
            <option value="agent">AI Agent</option>
            <option value="worker">Worker BullMQ</option>
            <option value="system">System</option>
          </select>
        </div>
      </div>

      {loading ? (
        <LoadingSkeletonRows rows={5} label="Memuat catatan log audit..." />
      ) : error ? (
        <ErrorStatePanel
          title="Gagal memuat log audit"
          message={error}
          onRetry={() => void fetchLogs()}
        />
      ) : logs.length === 0 ? (
        <EmptyStatePanel
          title="Tidak ada entri log audit pada filter ini"
          description="Coba ubah filter pencarian atau jalankan aktivitas triage untuk melihat jejak baru."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0b1220]/90 backdrop-blur-md">
          <table className="w-full min-w-[740px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-[#060b16] text-xs font-semibold text-slate-400 uppercase">
                <th className="px-4 py-3">Waktu (UTC)</th>
                <th className="px-4 py-3">Aktor</th>
                <th className="px-4 py-3">Aksi &amp; Resource</th>
                <th className="px-4 py-3">Klasifikasi</th>
                <th className="px-4 py-3">Model Router</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {logs.map((log) => {
                const label = auditActionLabel(log.action, log.metadata);
                return (
                <tr key={log.id} className="transition hover:bg-slate-800/40">
                  <td className="font-mono-data px-4 py-3 align-top text-xs whitespace-nowrap text-slate-400">
                    {log.createdAt.replace("T", " ").slice(0, 19)}Z
                  </td>
                  <td className="px-4 py-3 align-top">
                    <span className="font-mono-data rounded border border-slate-700 bg-[#060b16] px-2 py-0.5 text-xs font-semibold text-slate-200">
                      {log.actorType}
                    </span>
                  </td>
                  <td className="px-4 py-3 align-top">
                    {label ? <p className="text-sm font-semibold text-slate-100">{label}</p> : null}
                    <p className="font-mono-data text-xs font-bold text-teal-300">
                      {log.action}
                    </p>
                    <p className="font-mono-data mt-0.5 text-[11px] text-slate-400">
                      {log.resourceType}
                      {log.resourceId ? ` : ${log.resourceId}` : ""}
                    </p>
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap">
                    <ClassificationBadge classification={log.dataClassification} />
                  </td>
                  <td className="font-mono-data px-4 py-3 align-top text-xs text-slate-300">
                    {log.modelProvider
                      ? `${log.modelProvider}${log.modelName ? ` (${log.modelName})` : ""}`
                      : "N/A"}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
