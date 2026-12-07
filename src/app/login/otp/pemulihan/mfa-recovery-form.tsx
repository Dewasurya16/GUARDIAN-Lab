"use client";

import React, { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ErrorAlert, INLINE_LINK, InlineSpinner, PRIMARY_BUTTON, SECONDARY_BUTTON } from "../../auth-ui";
import { CODE_LENGTH, formatCooldown } from "../../email-code-input";
import { OneTimeCodeField } from "../../one-time-code-field";
import { postJson } from "../client-api";
import { SignOutButton } from "../sign-out-button";

const ERROR_ID = "mfa-recovery-error";
const HINT_ID = "mfa-recovery-hint";

type Phase = "idle" | "sending" | "confirming";

export function MfaRecoveryForm({ next, maskedEmail }: { next: string; maskedEmail: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  // Separate from phase: whether a code exists for this visit decides which screen shows, busy or not.
  const [codeRequested, setCodeRequested] = useState(false);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const nextQuery = `?next=${encodeURIComponent(next)}`;

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((left) => Math.max(0, left - 1)), 1_000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  function showError(message: string) {
    setError(message);
    setNotice(null);
    setErrorKey((key) => key + 1);
  }

  /** Shared answers: a lost session or a missing authenticator mean this screen is the wrong place. */
  function leaveIfMisplaced(status: number, code?: string): boolean {
    if (status === 401) {
      router.replace("/login");
      return true;
    }
    if (code === "MFA_NOT_ENROLLED") {
      router.replace(`/login/otp/daftar${nextQuery}`);
      return true;
    }
    return false;
  }

  async function sendCode() {
    setPhase("sending");
    setError(null);
    try {
      const result = await postJson<{ cooldownSeconds?: number }>("/api/auth/mfa/recover/send");
      if (leaveIfMisplaced(result.status, result.body.error?.code)) return;
      if (!result.ok) {
        showError(result.body.error?.message ?? "Kode belum bisa dikirim. Coba lagi sebentar lagi.");
        // A cooldown means a code from a moment ago is still valid: let the reader type it.
        if (result.body.error?.code === "COOLDOWN_ACTIVE") setCodeRequested(true);
        return;
      }
      setCooldown(result.body.cooldownSeconds ?? 60);
      setNotice(`Kode dikirim ke ${maskedEmail}. Periksa juga folder spam.`);
      setCodeRequested(true);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } catch {
      showError("Koneksi terputus saat meminta kode. Periksa jaringan lalu coba lagi.");
    } finally {
      setPhase("idle");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.length !== CODE_LENGTH || phase !== "idle") return;
    setPhase("confirming");
    setError(null);
    try {
      const result = await postJson("/api/auth/mfa/recover/confirm", { code });
      if (leaveIfMisplaced(result.status, result.body.error?.code)) return;
      if (result.ok) {
        setNotice("Authenticator lama sudah dihapus. Daftarkan HP baru Anda.");
        router.replace(`/login/otp/daftar${nextQuery}`);
        return;
      }
      const dead = ["OTP_EXPIRED", "OTP_ATTEMPTS_EXCEEDED", "OTP_NOT_FOUND"].includes(result.body.error?.code ?? "");
      if (dead) setCode("");
      showError(result.body.error?.message ?? "Kode belum bisa diperiksa. Coba lagi.");
      setPhase("idle");
      inputRef.current?.focus();
    } catch {
      showError("Koneksi terputus saat memeriksa kode. Periksa jaringan lalu coba lagi.");
      setPhase("idle");
    }
  }

  const busy = phase === "sending" || phase === "confirming";

  if (!codeRequested) {
    return (
      <div className="space-y-4">
        <div className="auth-field text-sm text-stone">
          <p>Kami akan mengirim kode 6 digit ke:</p>
          {/* Own line: a long address wraps at its edge instead of splitting mid-sentence. */}
          <p className="font-mono-data mt-1 font-semibold [overflow-wrap:anywhere] text-ink">{maskedEmail}</p>
        </div>

        <div className="auth-field rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-3 text-sm text-[var(--status-warn-text)] [text-wrap:pretty]">
          <p className="font-mono-data text-[11px] font-bold tracking-[0.14em] uppercase">Yang akan terjadi</p>
          <p className="mt-1">
            Setelah kode benar, <span className="font-semibold">authenticator lama dihapus dari akun ini</span> dan Anda
            langsung mendaftarkan HP baru. Kode di HP lama tidak akan berlaku lagi.
          </p>
        </div>

        {error ? <ErrorAlert key={errorKey} id={ERROR_ID} message={error} /> : null}

        <button type="button" onClick={() => void sendCode()} disabled={busy} className={`${PRIMARY_BUTTON} auth-field`}>
          {phase === "sending" ? (
            <>
              <InlineSpinner />
              Mengirim Kode...
            </>
          ) : (
            "Kirim Kode ke Email"
          )}
        </button>

        <p className="text-center text-xs text-stone">
          <Link href={`/login/otp${nextQuery}`} className={INLINE_LINK}>
            Kembali ke kode authenticator
          </Link>
        </p>

        <SignOutButton disabled={busy} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p id={HINT_ID} className="auth-field text-sm text-stone [text-wrap:pretty]">
        Masukkan kode dari email. Kode berlaku 10 menit dan hanya bisa dipakai sekali.
      </p>

      {notice ? (
        <p
          role="status"
          className="auth-field rounded-md border border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] px-3 py-2 text-sm break-words text-[var(--status-safe-text)]"
        >
          {notice}
        </p>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
        <OneTimeCodeField
          id="mfa-recovery-code"
          label="Kode Pemulihan"
          value={code}
          onChange={setCode}
          disabled={phase === "confirming"}
          describedBy={error ? `${HINT_ID} ${ERROR_ID}` : HINT_ID}
          invalid={Boolean(error)}
          inputRef={inputRef}
        />

        {error ? <ErrorAlert key={errorKey} id={ERROR_ID} message={error} /> : null}

        <button type="submit" disabled={code.length !== CODE_LENGTH || busy} className={`${PRIMARY_BUTTON} auth-field`}>
          {phase === "confirming" ? (
            <>
              <InlineSpinner />
              Memeriksa Kode...
            </>
          ) : (
            "Hapus Authenticator Lama"
          )}
        </button>
      </form>

      <button
        type="button"
        onClick={() => void sendCode()}
        disabled={busy || cooldown > 0}
        aria-describedby={cooldown > 0 ? "mfa-recovery-cooldown" : undefined}
        className={`${SECONDARY_BUTTON} w-full`}
      >
        {phase === "sending" ? (
          <>
            <InlineSpinner />
            Mengirim...
          </>
        ) : (
          "Kirim Ulang Kode"
        )}
      </button>
      {cooldown > 0 ? (
        <p id="mfa-recovery-cooldown" className="text-center text-xs text-stone tabular-nums">
          Kirim ulang tersedia dalam {formatCooldown(cooldown)}
        </p>
      ) : null}

      <SignOutButton disabled={busy} />
    </div>
  );
}
