"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStepUp } from "@/components/auth/step-up-dialog";
import { ButtonSpinner, EmptyStatePanel, ErrorStatePanel, LoadingSkeletonRows } from "@/components/ui/state-views";
import { needsBackupAdmin, type ManagedUser, type UserChange } from "@/features/users/rules";

interface UsersPayload {
  users: ManagedUser[];
  readOnly: boolean;
  selfId: string;
}

type RowStatus = { tone: "ok" | "error"; text: string };
type Busy = { id: string; action: "role" | "status" | "reset" | "mfa" } | null;

const ROLE_LABEL = { soc_analyst: "Analis SOC", admin: "Admin SOC" } as const;
const DATE = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });

const ACTION_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-hairline bg-surface px-3 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-tag disabled:cursor-not-allowed disabled:opacity-50";

async function readJson<T>(response: Response): Promise<{ data?: T; error?: { message?: string } }> {
  return (await response.json().catch(() => ({}))) as { data?: T; error?: { message?: string } };
}

export function UsersClient() {
  const [payload, setPayload] = useState<UsersPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [rowStatus, setRowStatus] = useState<Record<string, RowStatus | undefined>>({});
  const [mfaTarget, setMfaTarget] = useState<ManagedUser | null>(null);
  const mfaDialogRef = useRef<HTMLDialogElement | null>(null);
  // Role, status, password and authenticator changes need an authenticator code from the last five minutes.
  const stepUp = useStepUp();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/users", { cache: "no-store" });
      const body = await readJson<UsersPayload>(response);
      if (!response.ok || !body.data) throw new Error(body.error?.message ?? "Daftar user gagal dimuat.");
      setPayload(body.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Daftar user gagal dimuat.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const users = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = payload?.users ?? [];
    return q ? all.filter((user) => `${user.fullName} ${user.email} ${user.department}`.toLowerCase().includes(q)) : all;
  }, [payload, query]);

  const counts = useMemo(() => {
    const all = payload?.users ?? [];
    return {
      total: all.length,
      admins: all.filter((user) => user.role === "admin" && user.isActive).length,
      inactive: all.filter((user) => !user.isActive).length,
    };
  }, [payload]);

  async function change(user: ManagedUser, patch: UserChange, action: "role" | "status", success: string) {
    setBusy({ id: user.id, action });
    setRowStatus((current) => ({ ...current, [user.id]: undefined }));
    try {
      const response = await stepUp.run(() =>
        fetch(`/api/admin/users/${user.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        }),
      );
      const body = await readJson<ManagedUser>(response);
      if (!response.ok || !body.data) throw new Error(body.error?.message ?? "Perubahan gagal disimpan.");
      const updated = body.data;
      setPayload((current) => current && { ...current, users: current.users.map((item) => (item.id === updated.id ? updated : item)) });
      setRowStatus((current) => ({ ...current, [user.id]: { tone: "ok", text: success } }));
    } catch (err) {
      setRowStatus((current) => ({ ...current, [user.id]: { tone: "error", text: err instanceof Error ? err.message : "Perubahan gagal disimpan." } }));
    } finally {
      setBusy(null);
    }
  }

  async function resetPassword(user: ManagedUser) {
    setBusy({ id: user.id, action: "reset" });
    try {
      const response = await stepUp.run(() => fetch(`/api/admin/users/${user.id}/reset-password`, { method: "POST" }));
      const body = await readJson<{ to: string }>(response);
      if (!response.ok) throw new Error(body.error?.message ?? "Email reset gagal dikirim.");
      setRowStatus((current) => ({ ...current, [user.id]: { tone: "ok", text: `Tautan atur ulang sandi dikirim ke ${body.data?.to ?? user.email}.` } }));
    } catch (err) {
      setRowStatus((current) => ({ ...current, [user.id]: { tone: "error", text: err instanceof Error ? err.message : "Email reset gagal dikirim." } }));
    } finally {
      setBusy(null);
    }
  }

  function askMfaReset(user: ManagedUser) {
    setMfaTarget(user);
    mfaDialogRef.current?.showModal();
  }

  async function resetAuthenticator(user: ManagedUser) {
    mfaDialogRef.current?.close();
    setBusy({ id: user.id, action: "mfa" });
    setRowStatus((current) => ({ ...current, [user.id]: undefined }));
    try {
      const response = await stepUp.run(() => fetch(`/api/admin/users/${user.id}/mfa`, { method: "DELETE" }));
      const body = await readJson<{ removed: number }>(response);
      if (!response.ok) throw new Error(body.error?.message ?? "Authenticator belum bisa direset.");
      const text = body.data?.removed
        ? "Authenticator dihapus dan semua sesinya diakhiri. Saat masuk lagi, user memindai kode QR baru."
        : "User ini belum memasang authenticator, jadi tidak ada yang dihapus.";
      setRowStatus((current) => ({ ...current, [user.id]: { tone: "ok", text } }));
    } catch (err) {
      setRowStatus((current) => ({ ...current, [user.id]: { tone: "error", text: err instanceof Error ? err.message : "Authenticator belum bisa direset." } }));
    } finally {
      setBusy(null);
    }
  }

  const readOnly = payload?.readOnly ?? false;

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">Khusus Admin</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">Manajemen User</h1>
        <p className="mt-1 max-w-3xl text-sm text-stone">
          Atur peran dan status akun analis, kirim tautan atur ulang kata sandi, dan buka riwayat scan atau log audit tiap user. Setiap perubahan tercatat di log audit.
        </p>
      </div>

      {payload && !payload.readOnly && needsBackupAdmin(payload.users) ? (
        <div
          role="note"
          className="rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 text-sm text-[var(--status-warn-text)] [text-wrap:pretty]"
        >
          <p className="font-semibold">Baru ada satu admin aktif.</p>
          <p className="mt-0.5">
            Jika HP dan email admin itu sama-sama hilang, tidak ada yang bisa menekan Reset Authenticator untuknya. Jadikan
            satu analis tepercaya sebagai admin kedua, dan pastikan ia sudah memasang authenticator.
          </p>
        </div>
      ) : null}

      {payload ? (
        <dl className="grid grid-cols-3 gap-3">
          {[
            { label: "Total akun", value: counts.total },
            { label: "Admin aktif", value: counts.admins },
            { label: "Nonaktif", value: counts.inactive },
          ].map((item) => (
            <div key={item.label} className="rounded-lg border border-hairline bg-surface px-4 py-3">
              <dt className="text-xs text-stone">{item.label}</dt>
              <dd className="font-mono-data mt-0.5 text-xl font-bold text-ink tabular-nums">{item.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {readOnly ? (
        <p role="note" className="rounded-lg border border-hairline bg-tag px-4 py-3 text-sm text-ink">
          Mode simulasi: daftar ini hanya untuk dilihat. Hubungkan Supabase untuk mengubah peran, status, atau mengirim reset kata sandi.
        </p>
      ) : null}

      <div className="max-w-sm">
        <label htmlFor="users-search" className="block text-xs font-semibold text-stone">Cari nama, email, atau unit</label>
        <input
          id="users-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Contoh: diskominfo"
          className="mt-1 block min-h-11 w-full rounded-md border border-hairline bg-surface px-3 py-2 text-sm text-ink placeholder:text-stone"
        />
      </div>

      {loading ? (
        <LoadingSkeletonRows rows={4} label="Memuat daftar user..." />
      ) : error ? (
        <ErrorStatePanel title="Daftar user gagal dimuat" message={error} onRetry={() => void load()} />
      ) : users.length === 0 ? (
        <EmptyStatePanel
          title={query ? "Tidak ada user yang cocok" : "Belum ada user"}
          description={query ? "Coba kata kunci lain, misalnya sebagian alamat email." : "User baru muncul di sini setelah mendaftar lewat halaman masuk."}
        />
      ) : (
        <ul className="space-y-3">
          {users.map((user) => {
            const isSelf = user.id === payload?.selfId;
            const status = rowStatus[user.id];
            const rowBusy = busy?.id === user.id ? busy.action : null;
            const nextRole = user.role === "admin" ? "soc_analyst" : "admin";
            return (
              <li key={user.id} className="rounded-lg border border-hairline bg-surface p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-semibold text-ink">{user.fullName || user.email}</p>
                      {isSelf ? <span className="rounded bg-tag px-2 py-0.5 text-[11px] font-semibold text-ink">Anda</span> : null}
                      <span className={`font-mono-data rounded border px-2 py-0.5 text-[11px] font-bold uppercase ${user.role === "admin" ? "border-terracotta text-terracotta" : "border-hairline text-stone"}`}>
                        {ROLE_LABEL[user.role]}
                      </span>
                      <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${user.isActive ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                        {user.isActive ? "Aktif" : "Nonaktif"}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-stone">{user.email}</p>
                    <p className="text-xs text-stone">{user.department} · terdaftar {DATE.format(new Date(user.createdAt))}</p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link href={`/dashboard/riwayat?user=${user.id}`} className={ACTION_BUTTON}>Riwayat Scan</Link>
                    <Link href={`/dashboard/audit-logs?user=${user.id}`} className={ACTION_BUTTON}>Log Audit</Link>
                    <button
                      type="button"
                      className={ACTION_BUTTON}
                      disabled={readOnly || isSelf || busy !== null}
                      title={isSelf ? "Peran Anda sendiri tidak bisa diubah dari sini." : undefined}
                      onClick={() => void change(user, { role: nextRole }, "role", `Peran diubah menjadi ${ROLE_LABEL[nextRole]}.`)}
                    >
                      {rowBusy === "role" ? <ButtonSpinner /> : null}
                      {user.role === "admin" ? "Jadikan Analis" : "Jadikan Admin"}
                    </button>
                    <button
                      type="button"
                      className={ACTION_BUTTON}
                      disabled={readOnly || isSelf || busy !== null}
                      onClick={() => void change(user, { isActive: !user.isActive }, "status", user.isActive ? "Akun dinonaktifkan. Aksesnya langsung terputus." : "Akun diaktifkan kembali.")}
                    >
                      {rowBusy === "status" ? <ButtonSpinner /> : null}
                      {user.isActive ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                    <button
                      type="button"
                      className={ACTION_BUTTON}
                      disabled={readOnly || !user.isActive || busy !== null}
                      onClick={() => void resetPassword(user)}
                    >
                      {rowBusy === "reset" ? <ButtonSpinner /> : null}
                      Kirim Reset Sandi
                    </button>
                    <button
                      type="button"
                      className={ACTION_BUTTON}
                      disabled={readOnly || isSelf || busy !== null}
                      title={isSelf ? "Untuk akun sendiri, pakai kode cadangan atau minta admin lain mereset." : undefined}
                      onClick={() => askMfaReset(user)}
                    >
                      {rowBusy === "mfa" ? <ButtonSpinner /> : null}
                      Reset Authenticator
                    </button>
                  </div>
                </div>
                {status ? (
                  <p role={status.tone === "error" ? "alert" : "status"} className={`mt-2 text-xs ${status.tone === "error" ? "text-rose-300" : "text-emerald-300"}`}>
                    {status.text}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <dialog
        ref={mfaDialogRef}
        aria-labelledby="mfa-reset-title"
        aria-describedby="mfa-reset-desc"
        onClose={() => setMfaTarget(null)}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-hairline bg-surface p-0 text-ink backdrop:bg-black/50"
      >
        <div className="space-y-4 p-5">
          <h2 id="mfa-reset-title" className="text-lg font-bold [text-wrap:balance]">
            Reset authenticator {mfaTarget?.fullName || mfaTarget?.email}?
          </h2>
          <div id="mfa-reset-desc" className="space-y-2 text-sm text-stone [text-wrap:pretty]">
            <p>Kode di aplikasi authenticator user ini berhenti berlaku, dan semua sesi aktifnya langsung diakhiri.</p>
            <p>Saat masuk lagi, user harus memindai kode QR baru. Lakukan ini hanya setelah memastikan identitasnya, misalnya lewat telepon.</p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => mfaDialogRef.current?.close()}
              className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-sm font-semibold"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => mfaTarget && void resetAuthenticator(mfaTarget)}
              className="inline-flex min-h-11 items-center rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-2 text-sm font-semibold text-[var(--status-danger-text)] transition hover:brightness-110"
            >
              Hapus Authenticator
            </button>
          </div>
        </div>
      </dialog>
      {stepUp.dialog}
    </div>
  );
}
