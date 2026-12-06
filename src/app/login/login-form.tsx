"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { startGuardianPageLoader } from "@/components/theme/guardian-loader-script";
import type { AnalystRole } from "@/lib/db/database.types";

type AuthMode = "login" | "register";

interface LoginFormProps {
  supabaseReady: boolean;
  supabaseAdminReady: boolean;
  simulationAllowed: boolean;
  initialNotice?: string;
  initialMode?: AuthMode;
  redirectTarget: string;
}

function InlineSpinner() {
  return (
    <span
      aria-hidden="true"
      className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

export function LoginForm({
  supabaseReady,
  supabaseAdminReady,
  simulationAllowed,
  initialNotice,
  initialMode = "login",
  redirectTarget,
}: LoginFormProps) {
  const router = useRouter();
  const [activeMode, setActiveMode] = useState<AuthMode>(initialMode);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [fullName, setFullName] = useState("");
  const [department, setDepartment] = useState("SOC");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [simRole, setSimRole] = useState<AnalystRole>("soc_analyst");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  function switchMode(nextMode: AuthMode) {
    if (submitting || nextMode === activeMode) {
      return;
    }
    setActiveMode(nextMode);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleLiveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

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

  async function handleRegisterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedName = fullName.trim();
    const trimmedEmail = regEmail.trim();
    const trimmedDept = department.trim() || "SOC";

    if (trimmedName.length < 2) {
      setErrorMessage("Nama lengkap minimal 2 karakter.");
      return;
    }
    if (!trimmedEmail.includes("@")) {
      setErrorMessage("Format email belum lengkap, contoh: analis@instansi.go.id");
      return;
    }
    if (regPassword.length < 8 || regPassword.length > 72) {
      setErrorMessage("Kata sandi harus terdiri dari 8 sampai 72 karakter.");
      return;
    }
    if (!/[A-Za-z]/.test(regPassword) || !/\d/.test(regPassword)) {
      setErrorMessage("Kata sandi wajib memuat kombinasi huruf dan angka.");
      return;
    }
    if (regPassword !== confirmPassword) {
      setErrorMessage("Konfirmasi kata sandi tidak sama dengan kata sandi.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: trimmedName,
          department: trimmedDept,
          email: trimmedEmail,
          password: regPassword,
          confirmPassword,
        }),
      });

      const body = (await response.json()) as {
        ok?: boolean;
        signedIn?: boolean;
        message?: string;
        user?: { email?: string };
        error?: { message?: string };
      };

      if (!response.ok) {
        setErrorMessage(
          body.error?.message ?? "Gagal mendaftarkan akun baru. Coba ulangi kembali.",
        );
        return;
      }

      if (body.signedIn) {
        startGuardianPageLoader();
        router.push(redirectTarget);
        router.refresh();
        return;
      }

      setEmail(body.user?.email ?? trimmedEmail.toLowerCase());
      setPassword("");
      setRegPassword("");
      setConfirmPassword("");
      setActiveMode("login");
      setSuccessMessage(
        body.message ??
          "Akun berhasil dibuat. Silakan masuk menggunakan email dan kata sandi Anda.",
      );
    } catch {
      setErrorMessage(
        "Koneksi ke server registrasi terputus. Coba ulangi beberapa saat lagi.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSimulationEnter() {
    setErrorMessage(null);
    setSuccessMessage(null);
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
      <div
        role="tablist"
        aria-label="Mode autentikasi analis"
        className="grid grid-cols-2 gap-1 rounded-md border border-hairline bg-canvas p-1"
      >
        <button
          id="auth-tab-login"
          type="button"
          role="tab"
          aria-selected={activeMode === "login"}
          aria-controls="auth-panel-login"
          disabled={submitting}
          onClick={() => switchMode("login")}
          className={`min-h-11 rounded px-3 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta ${
            activeMode === "login"
              ? "bg-terracotta font-bold text-terracotta-fg"
              : "font-semibold text-stone hover:bg-tag hover:text-ink"
          }`}
        >
          Masuk
        </button>

        <button
          id="auth-tab-register"
          type="button"
          role="tab"
          aria-selected={activeMode === "register"}
          aria-controls="auth-panel-register"
          disabled={submitting}
          onClick={() => switchMode("register")}
          className={`min-h-11 rounded px-3 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta ${
            activeMode === "register"
              ? "bg-terracotta font-bold text-terracotta-fg"
              : "font-semibold text-stone hover:bg-tag hover:text-ink"
          }`}
        >
          Daftar Akun
        </button>
      </div>

      {initialNotice ? (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-text)]"
        >
          {initialNotice}
        </div>
      ) : null}

      {successMessage ? (
        <div
          role="status"
          className="rounded-md border border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] px-4 py-3 text-sm text-[var(--status-safe-text)]"
        >
          {successMessage}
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
            untuk mengaktifkan login dan registrasi produksi. Selama pengembangan lokal,
            gunakan panel Mode Simulasi Lokal di bawah.
          </p>
        </div>
      ) : null}

      {activeMode === "register" && supabaseReady && !supabaseAdminReady ? (
        <div className="rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 text-sm text-[var(--status-warn-text)]">
          <p className="font-semibold">
            Kunci Server Supabase Belum Diisi
          </p>
          <p className="mt-1 text-xs leading-relaxed opacity-90">
            Isi{" "}
            <code className="font-mono-data rounded border border-[var(--status-warn-border)] bg-surface px-1 text-ink">
              SUPABASE_SERVICE_ROLE_KEY
            </code>{" "}
            pada{" "}
            <code className="font-mono-data rounded border border-[var(--status-warn-border)] bg-surface px-1 text-ink">
              .env.local
            </code>{" "}
            lalu restart server agar pendaftaran langsung tanpa verifikasi email dapat aktif.
          </p>
        </div>
      ) : null}

      {activeMode === "login" ? (
        <form
          id="auth-panel-login"
          role="tabpanel"
          aria-labelledby="auth-tab-login"
          onSubmit={handleLiveSubmit}
          className="space-y-4"
          noValidate
        >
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
              disabled={submitting}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="analis@instansi.go.id"
              aria-describedby={errorMessage ? "auth-error-msg" : undefined}
              className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-terracotta disabled:opacity-60"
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
              disabled={submitting}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Masukkan kata sandi akun SOC"
              aria-describedby={errorMessage ? "auth-error-msg" : undefined}
              className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-terracotta disabled:opacity-60"
            />
          </div>

          {errorMessage ? (
            <p
              id="auth-error-msg"
              role="alert"
              className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-text)]"
            >
              {errorMessage}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting || !supabaseReady}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-terracotta px-4 py-2.5 text-sm font-bold text-terracotta-fg transition hover:bg-terracotta-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta disabled:cursor-not-allowed disabled:bg-tag disabled:text-stone"
          >
            {submitting ? (
              <>
                <InlineSpinner />
                Memverifikasi Sesi...
              </>
            ) : (
              "Masuk ke Ruang Operasi"
            )}
          </button>

          <p className="text-center text-xs text-stone">
            Belum memiliki akun analis?{" "}
            <button
              type="button"
              onClick={() => switchMode("register")}
              className="inline-flex min-h-11 items-center font-semibold text-terracotta underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
            >
              Daftar akun baru
            </button>
          </p>
        </form>
      ) : (
        <form
          id="auth-panel-register"
          role="tabpanel"
          aria-labelledby="auth-tab-register"
          onSubmit={handleRegisterSubmit}
          className="space-y-3.5"
          noValidate
        >
          <div>
            <label
              htmlFor="register-fullname"
              className="block text-sm font-semibold text-ink"
            >
              Nama Lengkap
            </label>
            <input
              id="register-fullname"
              name="fullName"
              type="text"
              autoComplete="name"
              required
              disabled={submitting}
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Contoh: Budi Santoso"
              aria-describedby={errorMessage ? "auth-error-msg" : undefined}
              className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-terracotta disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="register-department"
              className="block text-sm font-semibold text-ink"
            >
              Unit / Departemen
            </label>
            <input
              id="register-department"
              name="department"
              type="text"
              autoComplete="organization"
              disabled={submitting}
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
              placeholder="SOC"
              className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-terracotta disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="register-email"
              className="block text-sm font-semibold text-ink"
            >
              Email Analis Instansi
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              disabled={submitting}
              value={regEmail}
              onChange={(event) => setRegEmail(event.target.value)}
              placeholder="analis@instansi.go.id"
              aria-describedby={errorMessage ? "auth-error-msg" : undefined}
              className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-terracotta disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="register-password"
              className="block text-sm font-semibold text-ink"
            >
              Kata Sandi
            </label>
            <input
              id="register-password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              disabled={submitting}
              value={regPassword}
              onChange={(event) => setRegPassword(event.target.value)}
              placeholder="Minimal 8 karakter (huruf dan angka)"
              aria-describedby={
                errorMessage ? "auth-error-msg register-password-hint" : "register-password-hint"
              }
              className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-terracotta disabled:opacity-60"
            />
            <p id="register-password-hint" className="mt-1 text-xs text-stone">
              Akun langsung aktif sebagai Analis SOC tanpa perlu verifikasi email.
            </p>
          </div>

          <div>
            <label
              htmlFor="register-confirm-password"
              className="block text-sm font-semibold text-ink"
            >
              Konfirmasi Kata Sandi
            </label>
            <input
              id="register-confirm-password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              disabled={submitting}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Ulangi kata sandi"
              aria-describedby={errorMessage ? "auth-error-msg" : undefined}
              className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-terracotta disabled:opacity-60"
            />
          </div>

          {errorMessage ? (
            <p
              id="auth-error-msg"
              role="alert"
              className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-text)]"
            >
              {errorMessage}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting || !supabaseReady || !supabaseAdminReady}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-terracotta px-4 py-2.5 text-sm font-bold text-terracotta-fg transition hover:bg-terracotta-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta disabled:cursor-not-allowed disabled:bg-tag disabled:text-stone"
          >
            {submitting ? (
              <>
                <InlineSpinner />
                Mendaftarkan Akun...
              </>
            ) : (
              "Buat Akun Analis"
            )}
          </button>

          <p className="text-center text-xs text-stone">
            Sudah memiliki akun?{" "}
            <button
              type="button"
              onClick={() => switchMode("login")}
              className="inline-flex min-h-11 items-center font-semibold text-terracotta underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
            >
              Masuk di sini
            </button>
          </p>
        </form>
      )}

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
