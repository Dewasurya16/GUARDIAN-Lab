"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "@/lib/db/supabase-browser";

const INPUT =
  "mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone focus:border-terracotta";
const PRIMARY =
  "inline-flex min-h-11 w-full items-center justify-center rounded-md bg-terracotta px-4 py-2.5 text-sm font-bold text-terracotta-fg transition hover:bg-terracotta-hover disabled:cursor-not-allowed disabled:bg-tag disabled:text-stone";
const BACK_LINK =
  "inline-flex min-h-11 items-center text-sm font-medium text-stone underline-offset-4 transition hover:text-terracotta hover:underline";

export function ForgotPasswordForm({ supabaseReady }: { supabaseReady: boolean }) {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setErrorMessage("Format email belum lengkap, contoh: analis@instansi.go.id");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await createSupabaseBrowserClient().auth.resetPasswordForEmail(address, {
        redirectTo: `${window.location.origin}/login/atur-sandi`,
      });
      // Supabase answers the same for known and unknown addresses; only rate limits come back as errors.
      if (error?.status === 429) {
        setErrorMessage("Terlalu banyak permintaan. Tunggu sekitar satu menit lalu coba lagi.");
        return;
      }
      if (error) {
        setErrorMessage("Tautan belum bisa dikirim. Coba lagi beberapa saat lagi.");
        return;
      }
      setSent(true);
    } catch {
      setErrorMessage("Koneksi ke server autentikasi terputus. Coba ulangi beberapa saat lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!supabaseReady) {
    return (
      <div className="space-y-4">
        <p role="status" className="rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 text-sm text-[var(--status-warn-text)]">
          Pemulihan kata sandi membutuhkan Supabase. Koneksi Supabase belum dikonfigurasi di server ini.
        </p>
        <Link href="/login" className={BACK_LINK}>&larr; Kembali ke halaman masuk</Link>
      </div>
    );
  }

  if (sent) {
    return (
      <div className="space-y-4">
        <div role="status" className="rounded-md border border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] px-4 py-3 text-sm text-[var(--status-safe-text)]">
          <p className="font-semibold">Periksa kotak masuk Anda.</p>
          <p className="mt-1">
            Jika {email.trim()} terdaftar, tautan untuk membuat kata sandi baru sudah dikirim. Buka tautan itu di browser
            ini. Periksa juga folder spam.
          </p>
        </div>
        <Link href="/login" className={BACK_LINK}>&larr; Kembali ke halaman masuk</Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="forgot-email" className="block text-sm font-semibold text-ink">
          Email Analis Instansi
        </label>
        <input
          id="forgot-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="analis@instansi.go.id"
          aria-describedby={errorMessage ? "forgot-error-msg" : undefined}
          className={INPUT}
        />
      </div>

      {errorMessage ? (
        <p id="forgot-error-msg" role="alert" className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-text)]">
          {errorMessage}
        </p>
      ) : null}

      <button type="submit" disabled={submitting} className={PRIMARY}>
        {submitting ? "Mengirim tautan..." : "Kirim Tautan Atur Ulang"}
      </button>
      <Link href="/login" className={BACK_LINK}>&larr; Kembali ke halaman masuk</Link>
    </form>
  );
}
