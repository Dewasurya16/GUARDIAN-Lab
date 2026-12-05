"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { startGuardianPageLoader } from "@/components/theme/guardian-loader-script";
import type { AnalystRole } from "@/lib/db/database.types";

interface LoginFormProps {
  supabaseReady: boolean;
  simulationAllowed: boolean;
  initialNotice?: string;
  redirectTarget: string;
}

export function LoginForm({
  supabaseReady,
  simulationAllowed,
  initialNotice,
  redirectTarget,
}: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [simRole, setSimRole] = useState<AnalystRole>("soc_analyst");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleLiveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!email.includes("@")) {
      setErrorMessage("Format email belum lengkap, contoh: analis@instansi.go.id");
      return;
    }
    if (password.length < 6) {
      setErrorMessage("Kata sandi minimal 6 karakter.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "supabase",
          email: email.trim(),
          password,
        }),
      });

      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setErrorMessage(
          body.error?.message ?? "Gagal masuk. Periksa kembali email dan kata sandi.",
        );
        return;
      }

      startGuardianPageLoader();
      router.push(redirectTarget);
      router.refresh();
    } catch {
      setErrorMessage(
        "Koneksi ke server autentikasi terputus. Coba ulangi beberapa saat lagi.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSimulationEnter() {
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "simulation",
          role: simRole,
        }),
      });

      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setErrorMessage(body.error?.message ?? "Gagal memulai mode simulasi lokal.");
        return;
      }

      startGuardianPageLoader();
      router.push(redirectTarget);
      router.refresh();
    } catch {
      setErrorMessage("Gagal menghubungi endpoint login lokal.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {initialNotice ? (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-text)]"
        >
          {initialNotice}
        </div>
      ) : null}

      {!supabaseReady ? (
        <div className="rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 text-sm text-[var(--status-warn-text)]">
          <p className="font-semibold">
            Status Koneksi Supabase: Belum Dikonfigurasi
          </p>
          <p className="mt-1 text-xs leading-relaxed opacity-90">
            Isi kunci Supabase asli pada{" "}
            <code className="font-mono-data rounded border border-[var(--status-warn-border)] bg-surface px-1 text-ink">
              .env.local
            </code>{" "}
            untuk mengaktifkan login produksi. Selama pengembangan lokal, gunakan panel Mode
            Simulasi Lokal di bawah.
          </p>
        </div>
      ) : null}

      <form onSubmit={handleLiveSubmit} className="space-y-4" noValidate>
        <div>
          <label
            htmlFor="login-email"
            className="block text-sm font-semibold text-ink"
          >
            Email Analis Instansi
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="analis@instansi.go.id"
            aria-describedby={errorMessage ? "login-error-msg" : undefined}
            className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta"
          />
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="block text-sm font-semibold text-ink"
          >
            Kata Sandi
          </label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Masukkan kata sandi akun SOC"
            aria-describedby={errorMessage ? "login-error-msg" : undefined}
            className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta"
          />
        </div>

        {errorMessage ? (
          <p
            id="login-error-msg"
            role="alert"
            className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-text)]"
          >
            {errorMessage}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting || !supabaseReady}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-terracotta px-4 py-2.5 text-sm font-bold text-terracotta-fg transition hover:bg-terracotta-hover disabled:cursor-not-allowed disabled:bg-tag disabled:text-stone"
        >
          {submitting ? "Memverifikasi Sesi..." : "Masuk ke Ruang Operasi"}
        </button>
      </form>

      {simulationAllowed ? (
        <div className="border-t border-hairline pt-4">
          <p className="font-mono-data text-[11px] font-semibold tracking-[0.16em] text-terracotta uppercase">
            Pratinjau Pengembangan Lokal (Non-Produksi)
          </p>
          <p className="mt-1 text-xs leading-relaxed text-stone">
            Data disimpan persisten pada{" "}
            <code className="font-mono-data rounded border border-hairline bg-tag px-1 text-ink">
              .data/sim-store.json
            </code>{" "}
            dan diblokir otomatis di lingkungan produksi.
          </p>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <label htmlFor="sim-role-select" className="sr-only">
              Pilih Peran Simulasi
            </label>
            <select
              id="sim-role-select"
              value={simRole}
              onChange={(event) => setSimRole(event.target.value as AnalystRole)}
              className="min-h-11 rounded-md border border-hairline bg-canvas px-3 py-2 text-sm font-medium text-ink focus:border-terracotta"
            >
              <option value="soc_analyst">Peran: SOC Analyst</option>
              <option value="admin">Peran: Admin SOC</option>
            </select>

            <button
              type="button"
              disabled={submitting}
              onClick={handleSimulationEnter}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-md bg-terracotta px-4 py-2.5 text-sm font-bold text-terracotta-fg transition hover:bg-terracotta-hover disabled:opacity-60"
            >
              Masuk Mode Simulasi Lokal
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
