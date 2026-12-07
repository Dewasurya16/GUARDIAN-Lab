"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLoginStage } from "@/app/login/login-stage-context";
import { RecaptchaWidget } from "@/components/auth/recaptcha-widget";
import { startGuardianPageLoader } from "@/components/theme/guardian-loader-script";
import type { AnalystRole } from "@/lib/db/database.types";
import {
  ErrorAlert,
  Field,
  INLINE_LINK,
  INPUT,
  InlineSpinner,
  LABEL,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  prefersReducedMotion,
} from "./auth-ui";
import { afterLoginPath } from "./after-login";
import { EmailCodeStep } from "./email-code-step";

type AuthMode = "login" | "register";
type RegisterStep = 1 | 2;

interface LoginFormProps {
  supabaseReady: boolean;
  supabaseAdminReady: boolean;
  simulationAllowed: boolean;
  recaptchaSiteKey?: string | null;
  recaptchaMisconfigured?: boolean;
  initialNotice?: string;
  /** A green note on arrival, e.g. after moving the authenticator to a new phone. */
  initialSuccess?: string;
  initialMode?: AuthMode;
  redirectTarget: string;
  /** From emailVerificationPolicy on the server: whether a new account must confirm its email with a code. */
  emailVerification: "required" | "skipped_dev" | "unavailable";
}

interface Registered {
  email: string;
  signedIn: boolean;
  message: string | null;
}

/** Held in memory only while the code step is open, so a verified account can sign in without retyping. */
interface PendingVerification {
  email: string;
  password: string;
  /** null: no code has been sent in this visit yet (came from the sign-in tab). */
  codeSent: boolean | null;
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;



function passwordRules(password: string, confirm: string) {
  return [
    { id: "length", label: "8 sampai 72 karakter", ok: password.length >= 8 && password.length <= 72 },
    { id: "letter", label: "Memuat huruf", ok: /[A-Za-z]/.test(password) },
    { id: "digit", label: "Memuat angka", ok: /\d/.test(password) },
    { id: "match", label: "Konfirmasi sama", ok: confirm.length > 0 && password === confirm },
  ];
}


function StepIndicator({ step }: { step: RegisterStep }) {
  const steps: { n: RegisterStep; label: string }[] = [
    { n: 1, label: "Identitas" },
    { n: 2, label: "Data Akun" },
  ];
  return (
    <ol aria-label="Langkah pendaftaran" className="grid grid-cols-2 gap-2">
      {steps.map((item) => {
        const done = step > item.n;
        const current = step === item.n;
        return (
          <li key={item.n} aria-current={current ? "step" : undefined} className="space-y-1.5">
            <span className="block h-1 overflow-hidden rounded-sm bg-tag">
              <span
                className="auth-step-fill block h-full bg-terracotta"
                style={{ transform: `scaleX(${done || current ? 1 : 0})` }}
              />
            </span>
            <span className={`font-mono-data block text-[11px] font-semibold tracking-[0.14em] uppercase ${current ? "text-ink" : "text-stone"}`}>
              {item.n}. {item.label}
              {done ? <span className="sr-only"> (selesai)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}


export function LoginForm({
  supabaseReady,
  supabaseAdminReady,
  simulationAllowed,
  recaptchaSiteKey = null,
  recaptchaMisconfigured = false,
  initialNotice,
  initialSuccess,
  initialMode = "login",
  redirectTarget,
  emailVerification,
}: LoginFormProps) {
  const router = useRouter();
  const stage = useLoginStage();
  const [activeMode, setActiveMode] = useState<AuthMode>(initialMode);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [recaptchaToken, setRecaptchaToken] = useState<string | null>(null);
  const [captchaResetSignal, setCaptchaResetSignal] = useState(0);

  const [regStep, setRegStep] = useState<RegisterStep>(1);
  const [stepDirection, setStepDirection] = useState<"forward" | "back">("forward");
  const [fullName, setFullName] = useState("");
  const [department, setDepartment] = useState("SOC");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [registered, setRegistered] = useState<Registered | null>(null);
  const [verifying, setVerifying] = useState<PendingVerification | null>(null);

  const [simRole, setSimRole] = useState<AnalystRole>("soc_analyst");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [successMessage, setSuccessMessage] = useState<string | null>(initialSuccess ?? null);

  const timers = useRef<number[]>([]);
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const rules = passwordRules(regPassword, confirmPassword);
  const rulesMet = rules.filter((rule) => rule.ok).length;

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((id) => window.clearTimeout(id));
  }, []);

  // How far along the visitor is: the 3D core behind the card spins up as this rises.
  const { setCharge } = stage;
  useEffect(() => {
    if (registered) {
      setCharge(1);
      return;
    }
    if (verifying) {
      setCharge(0.95);
      return;
    }
    if (activeMode === "login") {
      const captchaActive = Boolean(recaptchaSiteKey);
      const filled =
        (EMAIL_SHAPE.test(email.trim()) ? 1 : 0) +
        (password.length >= 6 ? 1 : 0) +
        (captchaActive && recaptchaToken ? 1 : 0);
      setCharge(filled * (captchaActive ? 0.25 : 0.3));
      return;
    }
    const identity = (fullName.trim().length >= 2 ? 1 : 0) + (department.trim() ? 1 : 0);
    const account = (EMAIL_SHAPE.test(regEmail.trim()) ? 1 : 0) + rulesMet;
    setCharge(((identity + account) / 7) * 0.9);
  }, [activeMode, email, password, recaptchaSiteKey, recaptchaToken, fullName, department, regEmail, rulesMet, registered, verifying, setCharge]);

  function later(fn: () => void, ms: number) {
    timers.current.push(window.setTimeout(fn, prefersReducedMotion() ? 0 : ms));
  }

  function showError(message: string) {
    setErrorMessage(message);
    // A repeated error replays the nudge instead of sitting still.
    setErrorKey((key) => key + 1);
  }

  function switchMode(nextMode: AuthMode) {
    if (submitting || nextMode === activeMode) {
      return;
    }
    setActiveMode(nextMode);
    setVerifying(null);
    setErrorMessage(null);
    setSuccessMessage(null);
    setRecaptchaToken(null);
    if (nextMode === "register") {
      setRegStep(1);
      setStepDirection("forward");
      setRegistered(null);
    }
  }

  function goToStep(next: RegisterStep) {
    setStepDirection(next > regStep ? "forward" : "back");
    setRegStep(next);
    setErrorMessage(null);
    if (next > regStep) stage.pulse();
    // Screen-reader and keyboard users land on the new step's heading, not on a button that just vanished.
    later(() => stepHeadingRef.current?.focus(), 30);
  }

  function handleIdentityNext(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fullName.trim().length < 2) {
      showError("Nama lengkap minimal 2 karakter.");
      return;
    }
    goToStep(2);
  }

  async function handleLiveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!email.includes("@")) {
      showError("Format email belum lengkap, contoh: analis@instansi.go.id");
      return;
    }
    if (password.length < 6) {
      showError("Kata sandi minimal 6 karakter.");
      return;
    }
    if (recaptchaMisconfigured) {
      showError(
        "Konfigurasi Google reCAPTCHA belum lengkap. Pastikan Site Key dan Secret Key terisi di .env.local.",
      );
      return;
    }
    if (recaptchaSiteKey && !recaptchaToken) {
      showError("Centang verifikasi reCAPTCHA terlebih dahulu sebelum masuk.");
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
          ...(recaptchaSiteKey ? { recaptchaToken: recaptchaToken ?? "" } : {}),
        }),
      });

      const body = (await response.json()) as { nextStep?: string; error?: { code?: string; message?: string } };
      if (!response.ok) {
        if (recaptchaSiteKey) {
          setCaptchaResetSignal((signal) => signal + 1);
          setRecaptchaToken(null);
        }
        // Supabase checks the password before reporting an unconfirmed email, so this visitor owns the account.
        if (body.error?.code === "EMAIL_NOT_CONFIRMED") {
          setVerifying({ email: email.trim(), password, codeSent: null });
          return;
        }
        showError(body.error?.message ?? "Gagal masuk. Periksa kembali email dan kata sandi.");
        return;
      }

      startGuardianPageLoader();
      router.push(afterLoginPath(body.nextStep, redirectTarget));
      router.refresh();
    } catch {
      if (recaptchaSiteKey) {
        setCaptchaResetSignal((signal) => signal + 1);
        setRecaptchaToken(null);
      }
      showError("Koneksi ke server autentikasi terputus. Coba ulangi beberapa saat lagi.");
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
      goToStep(1);
      showError("Nama lengkap minimal 2 karakter.");
      return;
    }
    if (!trimmedEmail.includes("@")) {
      showError("Format email belum lengkap, contoh: analis@instansi.go.id");
      return;
    }
    if (regPassword.length < 8 || regPassword.length > 72) {
      showError("Kata sandi harus terdiri dari 8 sampai 72 karakter.");
      return;
    }
    if (!/[A-Za-z]/.test(regPassword) || !/\d/.test(regPassword)) {
      showError("Kata sandi wajib memuat kombinasi huruf dan angka.");
      return;
    }
    if (regPassword !== confirmPassword) {
      showError("Konfirmasi kata sandi tidak sama dengan kata sandi.");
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
        nextStep?: "verify_email" | "dashboard" | "login";
        codeSent?: boolean;
        message?: string;
        user?: { email?: string };
        error?: { message?: string };
      };

      if (!response.ok) {
        showError(body.error?.message ?? "Gagal mendaftarkan akun baru. Coba ulangi kembali.");
        return;
      }

      const createdEmail = body.user?.email ?? trimmedEmail.toLowerCase();
      const createdPassword = regPassword;
      setRegPassword("");
      setConfirmPassword("");

      if (body.nextStep === "verify_email") {
        setVerifying({ email: createdEmail, password: createdPassword, codeSent: Boolean(body.codeSent) });
        stage.pulse();
        return;
      }

      setRegistered({ email: createdEmail, signedIn: Boolean(body.signedIn), message: body.message ?? null });

      // Three sonar waves from the core: the account is live.
      stage.pulse();
      later(() => stage.pulse(), 320);
      later(() => stage.pulse(), 640);

      if (body.signedIn) {
        later(() => {
          startGuardianPageLoader();
          router.push(redirectTarget);
          router.refresh();
        }, 1500);
      }
    } catch {
      showError("Koneksi ke server registrasi terputus. Coba ulangi beberapa saat lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  function leaveVerification(prefillEmail: string, notice: string | null) {
    setVerifying(null);
    setRegistered(null);
    setActiveMode("login");
    setEmail(prefillEmail);
    setPassword("");
    setSuccessMessage(notice);
  }

  async function signInAfterVerification() {
    if (!verifying) return;
    const { email: verifiedEmail, password: verifiedPassword } = verifying;
    if (recaptchaSiteKey) {
      // reCAPTCHA tokens are single-use and cannot be silently minted after OTP confirmation.
      setRecaptchaToken(null);
      leaveVerification(
        verifiedEmail,
        "Email terverifikasi. Masukkan kata sandi dan centang verifikasi reCAPTCHA untuk melanjutkan.",
      );
      return;
    }
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "supabase", email: verifiedEmail, password: verifiedPassword }),
      });
      const body = (await response.json()) as { nextStep?: string; error?: { message?: string } };
      if (response.ok) {
        startGuardianPageLoader();
        router.push(afterLoginPath(body.nextStep, redirectTarget));
        router.refresh();
        return;
      }
      leaveVerification(verifiedEmail, "Email terverifikasi.");
      showError(body.error?.message ?? "Email terverifikasi, tetapi belum bisa masuk otomatis. Masukkan kata sandi Anda.");
    } catch {
      leaveVerification(verifiedEmail, "Email terverifikasi.");
      showError("Koneksi terputus sebelum sempat masuk. Masukkan kata sandi Anda untuk melanjutkan.");
    }
  }

  function continueToLogin() {
    if (!registered) return;
    setEmail(registered.email);
    setPassword("");
    setSuccessMessage(
      registered.message ?? "Akun berhasil dibuat. Silakan masuk menggunakan email dan kata sandi Anda.",
    );
    setRegistered(null);
    setActiveMode("login");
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
        showError(body.error?.message ?? "Gagal memulai mode simulasi lokal.");
        return;
      }

      startGuardianPageLoader();
      router.push(redirectTarget);
      router.refresh();
    } catch {
      showError("Gagal menghubungi endpoint login lokal.");
    } finally {
      setSubmitting(false);
    }
  }

  const registerBlocked = !supabaseReady || !supabaseAdminReady || emailVerification === "unavailable";
  const errorAlert = errorMessage ? <ErrorAlert key={errorKey} message={errorMessage} /> : null;
  const stepAnimation = stepDirection === "forward" ? "auth-step-forward" : "auth-step-back";

  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label="Mode autentikasi analis"
        className="relative grid grid-cols-2 gap-1 rounded-md border border-hairline bg-canvas p-1"
      >
        {/* One sliding plate behind both tabs, so switching reads as one physical piece moving. */}
        <span
          aria-hidden="true"
          className="auth-tab-plate absolute inset-y-1 left-1 w-[calc(50%-0.375rem)] rounded bg-terracotta"
          style={{ transform: activeMode === "register" ? "translateX(calc(100% + 0.25rem))" : "translateX(0)" }}
        />
        {(["login", "register"] as const).map((mode) => (
          <button
            key={mode}
            id={`auth-tab-${mode}`}
            type="button"
            role="tab"
            aria-selected={activeMode === mode}
            aria-controls={`auth-panel-${mode}`}
            disabled={submitting}
            onClick={() => switchMode(mode)}
            className={`relative z-[1] min-h-11 rounded px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta ${
              activeMode === mode
                ? "font-bold text-terracotta-fg"
                : "font-semibold text-stone hover:text-ink"
            }`}
          >
            {mode === "login" ? "Masuk" : "Daftar Akun"}
          </button>
        ))}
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
          className="auth-field rounded-md border border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] px-4 py-3 text-sm text-[var(--status-safe-text)]"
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
            lalu restart server agar pendaftaran akun dapat aktif.
          </p>
        </div>
      ) : null}

      {activeMode === "register" && supabaseReady && supabaseAdminReady && emailVerification === "unavailable" ? (
        <div className="rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 text-sm text-[var(--status-warn-text)]">
          <p className="font-semibold">Pendaftaran Belum Dibuka</p>
          <p className="mt-1 text-xs leading-relaxed opacity-90">
            Akun baru wajib memverifikasi email dengan kode, tetapi layanan email server belum dikonfigurasi. Hubungi
            Admin SOC.
          </p>
        </div>
      ) : null}

      {/* Perspective lives on this wrapper so each panel can turn in 3D as it enters. */}
      <div className="auth-stage">
        {verifying ? (
          <div key="verify" id={`auth-panel-${activeMode}`} role="tabpanel" aria-labelledby={`auth-tab-${activeMode}`}>
            <EmailCodeStep
              key={verifying.email}
              email={verifying.email}
              initialCodeSent={verifying.codeSent}
              onVerified={signInAfterVerification}
              onBack={() => leaveVerification(verifying.email, null)}
            />
          </div>
        ) : activeMode === "login" ? (
          <form
            key="login"
            id="auth-panel-login"
            role="tabpanel"
            aria-labelledby="auth-tab-login"
            onSubmit={handleLiveSubmit}
            className="auth-panel-turn space-y-4"
            noValidate
          >
            <Field>
              <label htmlFor="login-email" className={LABEL}>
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
                className={INPUT}
              />
            </Field>

            <Field>
              <label htmlFor="login-password" className={LABEL}>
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
                className={INPUT}
              />
            </Field>

            {supabaseReady ? (
              <p className="-mt-2 text-right">
                <Link
                  href="/login/lupa-sandi"
                  className="inline-flex min-h-11 items-center text-sm font-medium text-stone underline-offset-4 transition hover:text-terracotta hover:underline"
                >
                  Lupa kata sandi?
                </Link>
              </p>
            ) : null}

            {supabaseReady && recaptchaMisconfigured ? (
              <div
                role="alert"
                className="rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--status-warn-text)]"
              >
                <p className="font-semibold">Konfigurasi Google reCAPTCHA Belum Lengkap</p>
                <p className="mt-1 opacity-90">
                  Isi kedua kunci{" "}
                  <code className="font-mono-data rounded border border-[var(--status-warn-border)] bg-surface px-1 text-ink">
                    NEXT_PUBLIC_RECAPTCHA_SITE_KEY
                  </code>{" "}
                  dan{" "}
                  <code className="font-mono-data rounded border border-[var(--status-warn-border)] bg-surface px-1 text-ink">
                    RECAPTCHA_SECRET_KEY
                  </code>{" "}
                  pada{" "}
                  <code className="font-mono-data rounded border border-[var(--status-warn-border)] bg-surface px-1 text-ink">
                    .env.local
                  </code>{" "}
                  lalu restart server.
                </p>
              </div>
            ) : null}

            {supabaseReady && recaptchaSiteKey ? (
              <Field>
                <RecaptchaWidget
                  siteKey={recaptchaSiteKey}
                  resetSignal={captchaResetSignal}
                  disabled={submitting}
                  onTokenChange={setRecaptchaToken}
                />
              </Field>
            ) : null}

            {errorAlert}

            <button
              type="submit"
              disabled={submitting || !supabaseReady || recaptchaMisconfigured}
              className={PRIMARY_BUTTON}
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
              <button type="button" onClick={() => switchMode("register")} className={INLINE_LINK}>
                Daftar akun baru
              </button>
            </p>
          </form>
        ) : registered ? (
          <div key="registered" id="auth-panel-register" role="tabpanel" aria-labelledby="auth-tab-register" className="auth-panel-turn space-y-4 text-center">
            <svg viewBox="0 0 64 64" aria-hidden="true" className="mx-auto h-16 w-16 text-[var(--status-safe-text)]">
              <circle className="auth-check-ring" cx="32" cy="32" r="28" fill="none" stroke="currentColor" strokeWidth="3" />
              <path className="auth-check-mark" d="M20 33 l8 8 l16 -18" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div role="status" className="auth-field space-y-1">
              <p className="text-lg font-bold tracking-tight text-ink">Akun analis siap</p>
              <p className="text-sm break-words text-stone">
                {registered.signedIn
                  ? `${registered.email} terdaftar. Membuka ruang operasi...`
                  : `${registered.email} terdaftar. Masuk dengan kata sandi yang baru Anda buat.`}
              </p>
            </div>
            {registered.signedIn ? (
              <p className="flex min-h-11 items-center justify-center text-sm text-stone">
                <InlineSpinner />
                Mengalihkan
              </p>
            ) : (
              <button type="button" onClick={continueToLogin} className={`${PRIMARY_BUTTON} auth-field`}>
                Lanjut Masuk
              </button>
            )}
          </div>
        ) : (
          <div key="register" id="auth-panel-register" role="tabpanel" aria-labelledby="auth-tab-register" className="auth-panel-turn space-y-4">
            <StepIndicator step={regStep} />

            {regStep === 1 ? (
              <form key="step-1" onSubmit={handleIdentityNext} className={`space-y-3.5 ${stepAnimation}`} noValidate>
                <h3 ref={stepHeadingRef} tabIndex={-1} className="text-sm font-bold text-ink auth-step-heading">
                  Siapa Anda di tim SOC?
                </h3>
                <Field>
                  <label htmlFor="register-fullname" className={LABEL}>
                    Nama Lengkap
                  </label>
                  <input
                    id="register-fullname"
                    name="fullName"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    aria-describedby={errorMessage ? "auth-error-msg" : undefined}
                    className={INPUT}
                  />
                </Field>

                <Field>
                  <label htmlFor="register-department" className={LABEL}>
                    Unit / Departemen
                  </label>
                  <input
                    id="register-department"
                    name="department"
                    type="text"
                    autoComplete="organization"
                    value={department}
                    onChange={(event) => setDepartment(event.target.value)}
                    placeholder="SOC"
                    className={INPUT}
                  />
                </Field>

                {errorAlert}

                <button type="submit" disabled={registerBlocked} className={`${PRIMARY_BUTTON} auth-field`}>
                  Lanjut ke Data Akun
                </button>
              </form>
            ) : (
              <form key="step-2" onSubmit={handleRegisterSubmit} className={`space-y-3.5 ${stepAnimation}`} noValidate>
                <h3 ref={stepHeadingRef} tabIndex={-1} className="text-sm font-bold break-words text-ink auth-step-heading">
                  Buat akses masuk untuk {fullName.trim().split(/\s+/)[0] || "Anda"}
                </h3>
                <Field>
                  <label htmlFor="register-email" className={LABEL}>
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
                    className={INPUT}
                  />
                </Field>

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <Field>
                    <label htmlFor="register-password" className={LABEL}>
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
                      placeholder="Huruf dan angka"
                      aria-describedby={errorMessage ? "auth-error-msg register-password-rules" : "register-password-rules"}
                      className={INPUT}
                    />
                  </Field>
                  <Field>
                    <label htmlFor="register-confirm-password" className={LABEL}>
                      Ulangi Kata Sandi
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
                      placeholder="Ketik ulang"
                      aria-describedby={errorMessage ? "auth-error-msg register-password-rules" : "register-password-rules"}
                      className={INPUT}
                    />
                  </Field>
                </div>

                <ul id="register-password-rules" aria-label="Syarat kata sandi" className="auth-field grid grid-cols-2 gap-x-3 gap-y-1.5">
                  {rules.map((rule) => (
                    <li key={rule.id} className={`flex items-center gap-2 text-xs transition-colors ${rule.ok ? "text-[var(--status-safe-text)]" : "text-stone"}`}>
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border ${rule.ok ? "auth-rule-on border-current bg-[var(--status-safe-bg)]" : "border-hairline"}`}
                      >
                        {rule.ok ? (
                          <svg viewBox="0 0 12 12" className="h-3 w-3">
                            <path d="M2.5 6.2 l2.2 2.2 l4.8 -5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        ) : null}
                      </span>
                      {rule.label}
                      <span className="sr-only">{rule.ok ? ": terpenuhi" : ": belum"}</span>
                    </li>
                  ))}
                </ul>

                <p className="auth-field text-xs text-stone [text-wrap:pretty]">
                  {emailVerification === "skipped_dev"
                    ? "Mode pengembangan: layanan email belum dikonfigurasi, jadi akun langsung aktif tanpa verifikasi email."
                    : "Setelah mendaftar, kami mengirim kode 6 digit ke email ini untuk memastikan alamatnya milik Anda."}
                </p>

                {errorAlert}

                <div className="auth-field grid grid-cols-[auto_1fr] gap-2">
                  <button type="button" onClick={() => goToStep(1)} disabled={submitting} className={SECONDARY_BUTTON}>
                    Kembali
                  </button>
                  <button type="submit" disabled={submitting || registerBlocked} className={PRIMARY_BUTTON}>
                    {submitting ? (
                      <>
                        <InlineSpinner />
                        Mendaftarkan...
                      </>
                    ) : (
                      "Buat Akun Analis"
                    )}
                  </button>
                </div>
              </form>
            )}

            <p className="text-center text-xs text-stone">
              Sudah memiliki akun?{" "}
              <button type="button" onClick={() => switchMode("login")} disabled={submitting} className={INLINE_LINK}>
                Masuk di sini
              </button>
            </p>
          </div>
        )}
      </div>

      {simulationAllowed && activeMode === "login" ? (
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
