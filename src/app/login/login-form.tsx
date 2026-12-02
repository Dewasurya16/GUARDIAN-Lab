"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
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
          className="rounded-[3px] border border-red-500/50 bg-red-950/60 px-4 py-3 text-sm text-red-200"
        >
          {initialNotice}
        </div>
      ) : null}

      {!supabaseReady ? (
        <div className="rounded-[3px] border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-sm text-amber-100">
          <p className="font-semibold text-amber-300">
            Status Koneksi Supabase: Belum Dikonfigurasi
          </p>
          <p className="mt-1 text-xs leading-relaxed text-amber-100/90">
            Isi kunci Supabase asli pada{" "}
            <code className="font-mono-data rounded-[3px] bg-amber-900/60 px-1 text-amber-200">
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
            className="font-mono-data block text-[11px] font-semibold tracking-[0.16em] text-slate-300 uppercase"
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
            className="mt-1.5 block min-h-11 w-full rounded-[3px] border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-offset-1 focus:outline-teal-400"
          />
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="font-mono-data block text-[11px] font-semibold tracking-[0.16em] text-slate-300 uppercase"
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
            className="mt-1.5 block min-h-11 w-full rounded-[3px] border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-offset-1 focus:outline-teal-400"
          />
        </div>

        {errorMessage ? (
          <p
            id="login-error-msg"
            role="alert"
            className="rounded-[3px] border border-red-500/50 bg-red-950/60 px-3 py-2 text-sm text-red-200"
          >
            {errorMessage}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting || !supabaseReady}
          className="editorial-solid-cta ui-wipe-btn ui-wipe-primary inline-flex min-h-11 w-full items-center justify-center rounded-[3px] border border-teal-400 bg-teal-500 px-4 py-2.5 text-xs font-bold tracking-[0.18em] text-slate-950 uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300 disabled:cursor-not-allowed disabled:border-slate-800 disabled:bg-slate-800 disabled:text-slate-500"
        >
          <span className="ui-wipe-label">
            {submitting ? "Memverifikasi Sesi..." : "Masuk ke Ruang Operasi"}
          </span>
        </button>
      </form>

      {simulationAllowed ? (
        <div className="border-t border-slate-800 pt-4">
          <p className="font-mono-data text-[11px] font-semibold tracking-[0.16em] text-teal-300 uppercase">
            Pratinjau Pengembangan Lokal (Non-Produksi)
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Data disimpan persisten pada{" "}
            <code className="font-mono-data text-slate-300">.data/sim-store.json</code> dan
            diblokir otomatis di lingkungan produksi.
          </p>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <label htmlFor="sim-role-select" className="sr-only">
              Pilih Peran Simulasi
            </label>
            <select
              id="sim-role-select"
              value={simRole}
              onChange={(event) => setSimRole(event.target.value as AnalystRole)}
              className="min-h-11 rounded-[3px] border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-medium text-slate-100 focus:border-teal-400 focus:outline-2 focus:outline-offset-1 focus:outline-teal-400"
            >
              <option value="soc_analyst">Peran: SOC Analyst</option>
              <option value="admin">Peran: Admin SOC</option>
            </select>

            <button
              type="button"
              disabled={submitting}
              onClick={handleSimulationEnter}
              className="ui-wipe-btn inline-flex min-h-11 flex-1 items-center justify-center rounded-[3px] border border-teal-500/50 bg-teal-950/70 px-4 py-2.5 text-xs font-bold tracking-[0.14em] text-teal-200 uppercase hover:border-teal-300 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 disabled:opacity-60"
            >
              <span className="ui-wipe-label">Masuk Mode Simulasi Lokal</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
