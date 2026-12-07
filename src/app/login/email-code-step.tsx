"use client";

import React, { useEffect, useRef, useState, type FormEvent } from "react";
import { ErrorAlert, InlineSpinner, PRIMARY_BUTTON, SECONDARY_BUTTON } from "./auth-ui";
import { CODE_LENGTH, formatCooldown } from "./email-code-input";
import { OneTimeCodeField } from "./one-time-code-field";

const RESEND_COOLDOWN_SECONDS = 60;
const ERROR_ID = "email-code-error";
const HINT_ID = "email-code-hint";

// These codes mean the current code is spent; keeping the typed digits would only invite another failed try.
const DEAD_CODE_ERRORS = new Set(["OTP_EXPIRED", "OTP_ATTEMPTS_EXCEEDED", "OTP_NOT_FOUND"]);

interface EmailCodeStepProps {
  email: string;
  /** true: the sign-up already sent it. false: the sign-up tried and the email failed. null: send one now. */
  initialCodeSent: boolean | null;
  /** Called once the code is accepted; the parent signs in with the credentials it still holds. */
  onVerified: () => Promise<void>;
  onBack: () => void;
}

type Phase = "idle" | "sending" | "verifying";

interface ApiError {
  error?: { code?: string; message?: string };
}

export function EmailCodeStep({ email, initialCodeSent, onVerified, onBack }: EmailCodeStepProps) {
  const [code, setCode] = useState("");
  const [phase, setPhase] = useState<Phase>(initialCodeSent === null ? "sending" : "idle");
  const [error, setError] = useState<string | null>(
    initialCodeSent === false
      ? "Akun sudah dibuat, tetapi kode belum terkirim karena layanan email sedang bermasalah. Kirim ulang setelah hitungan selesai."
      : null,
  );
  const [errorKey, setErrorKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(initialCodeSent === true ? `Kode sudah dikirim ke ${email}.` : null);
  // A failed first send still stored a code server-side, so the server cooldown runs either way.
  const [cooldown, setCooldown] = useState(initialCodeSent === null ? 0 : RESEND_COOLDOWN_SECONDS);

  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const sentOnMount = useRef(false);

  function showError(message: string) {
    setError(message);
    setNotice(null);
    setErrorKey((key) => key + 1);
  }

  async function sendCode() {
    setPhase("sending");
    setError(null);
    try {
      const response = await fetch("/api/auth/verify-email/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = (await response.json()) as ApiError & { cooldownSeconds?: number };
      if (!response.ok) {
        showError(body.error?.message ?? "Kode belum bisa dikirim. Coba lagi sebentar lagi.");
        if (response.status === 503) setCooldown(RESEND_COOLDOWN_SECONDS);
        return;
      }
      setNotice(`Kode dikirim ke ${email}. Periksa juga folder spam.`);
      setCooldown(body.cooldownSeconds ?? RESEND_COOLDOWN_SECONDS);
      inputRef.current?.focus();
    } catch {
      showError("Koneksi terputus saat meminta kode. Periksa jaringan lalu coba lagi.");
    } finally {
      setPhase("idle");
    }
  }

  useEffect(() => {
    headingRef.current?.focus();
    // React StrictMode mounts twice in development; one visit must ask for one code.
    if (initialCodeSent === null && !sentOnMount.current) {
      sentOnMount.current = true;
      void sendCode();
    }
    // Mount only: the parent remounts this step (new key) for another address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((left) => Math.max(0, left - 1)), 1_000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.length !== CODE_LENGTH || phase !== "idle") return;

    setPhase("verifying");
    setError(null);
    try {
      const response = await fetch("/api/auth/verify-email/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, code }),
      });
      const body = (await response.json()) as ApiError;
      if (!response.ok) {
        showError(body.error?.message ?? "Kode belum bisa diperiksa. Coba lagi.");
        if (body.error?.code && DEAD_CODE_ERRORS.has(body.error.code)) setCode("");
        inputRef.current?.focus();
        setPhase("idle");
        return;
      }
      setNotice("Email terverifikasi. Membuka ruang operasi...");
      await onVerified();
    } catch {
      showError("Koneksi terputus saat memeriksa kode. Periksa jaringan lalu coba lagi.");
      setPhase("idle");
    }
  }

  const busy = phase !== "idle";
  const describedBy = error ? `${HINT_ID} ${ERROR_ID}` : HINT_ID;

  return (
    <div className="auth-panel-turn space-y-4">
      <div className="auth-field space-y-1">
        <h3 ref={headingRef} tabIndex={-1} className="auth-step-heading text-sm font-bold text-ink">
          Masukkan kode dari email
        </h3>
        <p id={HINT_ID} className="text-sm break-words text-stone [text-wrap:pretty]">
          Kode 6 digit dikirim ke <span className="font-semibold text-ink">{email}</span>. Berlaku 10 menit dan hanya
          bisa dipakai sekali.
        </p>
      </div>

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
          id="email-code"
          label="Kode Verifikasi"
          value={code}
          onChange={setCode}
          disabled={phase === "verifying"}
          describedBy={describedBy}
          invalid={Boolean(error)}
          inputRef={inputRef}
        />

        {error ? <ErrorAlert key={errorKey} id={ERROR_ID} message={error} /> : null}

        <button type="submit" disabled={code.length !== CODE_LENGTH || busy} className={`${PRIMARY_BUTTON} auth-field`}>
          {phase === "verifying" ? (
            <>
              <InlineSpinner />
              Memeriksa Kode...
            </>
          ) : (
            "Verifikasi dan Masuk"
          )}
        </button>
      </form>

      <div className="auth-field grid grid-cols-[auto_1fr] gap-2">
        <button type="button" onClick={onBack} disabled={phase === "verifying"} className={SECONDARY_BUTTON}>
          Kembali ke Masuk
        </button>
        <button
          type="button"
          onClick={() => void sendCode()}
          disabled={busy || cooldown > 0}
          aria-describedby={cooldown > 0 ? "email-code-cooldown" : undefined}
          className={SECONDARY_BUTTON}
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
      </div>

      {cooldown > 0 ? (
        <p id="email-code-cooldown" className="text-center text-xs text-stone tabular-nums">
          Kirim ulang tersedia dalam {formatCooldown(cooldown)}
        </p>
      ) : (
        <p className="text-center text-xs text-stone [text-wrap:pretty]">
          Tidak menerima kode? Periksa folder spam, lalu tekan Kirim Ulang Kode.
        </p>
      )}
    </div>
  );
}
