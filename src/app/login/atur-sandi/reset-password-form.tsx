"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { describeResetFailure } from "@/app/login/atur-sandi/reset-outcome";
import { startGuardianPageLoader } from "@/components/theme/guardian-loader-script";
import { createSupabaseBrowserClient } from "@/lib/db/supabase-browser";

// Long enough to read the confirmation before the dashboard loads.
const SUCCESS_REDIRECT_MS = 1500;

const MIN_PASSWORD = 8;

const INPUT =
  "mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta";
const PRIMARY =
  "inline-flex min-h-11 w-full items-center justify-center rounded-md bg-terracotta px-4 py-2.5 text-sm font-bold text-terracotta-fg transition hover:bg-terracotta-hover disabled:cursor-not-allowed disabled:bg-tag disabled:text-stone";
const BACK_LINK =
  "inline-flex min-h-11 items-center text-sm font-medium text-stone underline-offset-4 transition hover:text-terracotta hover:underline";

type LinkState = "checking" | "ready" | "invalid";

// A full page load, not router.push: the server must read the session cookies the browser client just
// wrote, and push followed by refresh could drop the navigation and leave the user on this form.
// Guarded so the button and the auto-redirect timer never start the navigation twice.
let dashboardOpening = false;
function openDashboard() {
  if (dashboardOpening) return;
  dashboardOpening = true;
  startGuardianPageLoader();
  window.location.assign("/dashboard");
}

export function ResetPasswordForm({ supabaseReady }: { supabaseReady: boolean }) {
  const [linkState, setLinkState] = useState<LinkState>(supabaseReady ? "checking" : "invalid");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [canContinue, setCanContinue] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(openDashboard, SUCCESS_REDIRECT_MS);
    return () => window.clearTimeout(timer);
  }, [saved]);

  useEffect(() => {
    if (!supabaseReady) return;
    let cancelled = false;
    const supabase = createSupabaseBrowserClient();
    // Supabase reports a used or expired link in the query or the hash, e.g. error_code=otp_expired.
    const failed = /error(_code|_description)?=/.test(window.location.search + window.location.hash);

    // getSession() waits for the client to finish reading the link (?code=...) and exchanging it for a session.
    // The exchange needs the code verifier saved when the link was requested, so it only works in that same browser.
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!cancelled) setLinkState(!failed && data.session ? "ready" : "invalid");
      })
      .catch(() => {
        if (!cancelled) setLinkState("invalid");
      });
    return () => {
      cancelled = true;
    };
  }, [supabaseReady]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setCanContinue(false);
    if (password.length < MIN_PASSWORD) {
      setErrorMessage(`Kata sandi minimal ${MIN_PASSWORD} karakter.`);
      return;
    }
    if (password !== confirm) {
      setErrorMessage("Konfirmasi kata sandi belum sama.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await createSupabaseBrowserClient().auth.updateUser({ password });
      if (error) {
        const failure = describeResetFailure(error.code);
        setErrorMessage(failure.message);
        setCanContinue(failure.canContinue);
        return;
      }
      setSaved(true);
    } catch {
      setErrorMessage("Koneksi ke server autentikasi terputus. Coba ulangi beberapa saat lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  if (saved) {
    return (
      <div className="space-y-4">
        <div role="status" className="rounded-md border border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] px-4 py-3 text-sm text-[var(--status-safe-text)]">
          <p className="font-semibold">Kata sandi berhasil diganti.</p>
          <p className="mt-1">Anda sudah masuk. Membuka dashboard...</p>
        </div>
        <button type="button" onClick={openDashboard} className={PRIMARY}>
          Buka Dashboard Sekarang
        </button>
      </div>
    );
  }

  if (linkState === "checking") {
    return (
      <p role="status" className="flex min-h-11 items-center gap-2 text-sm text-stone">
        <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-hairline border-t-terracotta" />
        Memeriksa tautan...
      </p>
    );
  }

  if (linkState === "invalid") {
    return (
      <div className="space-y-4">
        <div role="alert" className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-text)]">
          <p className="font-semibold">Tautan tidak bisa dipakai.</p>
          <p className="mt-1">
            {supabaseReady
              ? "Tautan sudah kedaluwarsa, sudah pernah dipakai, atau dibuka di browser lain. Minta tautan baru dari browser ini."
              : "Pemulihan kata sandi membutuhkan Supabase. Koneksi Supabase belum dikonfigurasi di server ini."}
          </p>
        </div>
        {supabaseReady ? (
          <Link href="/login/lupa-sandi" className={PRIMARY}>
            Minta Tautan Baru
          </Link>
        ) : null}
        <Link href="/login" className={BACK_LINK}>&larr; Kembali ke halaman masuk</Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="reset-password" className="block text-sm font-semibold text-ink">
          Kata Sandi Baru
        </label>
        <input
          id="reset-password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={`Minimal ${MIN_PASSWORD} karakter`}
          aria-describedby={errorMessage ? "reset-error-msg" : undefined}
          className={INPUT}
        />
      </div>
      <div>
        <label htmlFor="reset-confirm" className="block text-sm font-semibold text-ink">
          Ulangi Kata Sandi Baru
        </label>
        <input
          id="reset-confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          aria-describedby={errorMessage ? "reset-error-msg" : undefined}
          className={INPUT}
        />
      </div>

      {errorMessage ? (
        <p id="reset-error-msg" role="alert" className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-text)]">
          {errorMessage}
        </p>
      ) : null}

      <button type="submit" disabled={submitting} className={PRIMARY}>
        {submitting ? "Menyimpan..." : "Simpan Kata Sandi Baru"}
      </button>
      {canContinue ? (
        <button
          type="button"
          onClick={openDashboard}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-hairline bg-canvas px-4 py-2.5 text-sm font-bold text-ink transition hover:border-terracotta hover:text-terracotta"
        >
          Lanjut ke Dashboard
        </button>
      ) : null}
    </form>
  );
}
