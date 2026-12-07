"use client";

import React, { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startGuardianPageLoader } from "@/components/theme/guardian-loader-script";
import { ErrorAlert, INLINE_LINK, InlineSpinner, PRIMARY_BUTTON } from "../auth-ui";
import { BackupCodeForm } from "./backup-code-form";
import { CODE_LENGTH } from "../email-code-input";
import { OneTimeCodeField } from "../one-time-code-field";
import { postJson } from "./client-api";
import { CodeRefreshBar } from "./code-refresh-bar";
import { SignOutButton } from "./sign-out-button";

const HINT_ID = "mfa-code-hint";
const ERROR_ID = "mfa-code-error";

export function MfaChallengeForm({ next }: { next: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [useBackup, setUseBackup] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function showError(message: string) {
    setError(message);
    setErrorKey((key) => key + 1);
    inputRef.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.length !== CODE_LENGTH || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await postJson("/api/auth/mfa/verify", { code });
      if (result.ok) {
        startGuardianPageLoader();
        router.replace(next);
        router.refresh();
        return;
      }
      if (result.status === 401) {
        router.replace("/login");
        return;
      }
      if (result.body.error?.code === "MFA_NOT_ENROLLED") {
        router.replace(`/login/otp/daftar?next=${encodeURIComponent(next)}`);
        return;
      }
      setCode("");
      showError(result.body.error?.message ?? "Kode belum bisa diperiksa. Coba lagi.");
    } catch {
      showError("Koneksi terputus saat memeriksa kode. Periksa jaringan lalu coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  if (useBackup) {
    return (
      <div className="space-y-4">
        <BackupCodeForm next={next} />
        <p className="text-center text-xs text-stone">
          <button type="button" onClick={() => setUseBackup(false)} className={INLINE_LINK}>
            Kembali ke kode authenticator
          </button>
        </p>
        <SignOutButton />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p id={HINT_ID} className="auth-field text-sm text-stone [text-wrap:pretty]">
        Buka Google Authenticator atau aplikasi authenticator yang Anda pakai, lalu ketik 6 digit di baris GUARDIANS.
        Kode diperiksa begitu digit keenam masuk.
      </p>

      <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
        <OneTimeCodeField
          id="mfa-code"
          label="Kode Authenticator"
          value={code}
          onChange={setCode}
          disabled={submitting}
          describedBy={error ? `${HINT_ID} ${ERROR_ID}` : HINT_ID}
          invalid={Boolean(error)}
          inputRef={inputRef}
          autoSubmit
        />

        <CodeRefreshBar />

        {error ? <ErrorAlert key={errorKey} id={ERROR_ID} message={error} /> : null}

        <button type="submit" disabled={code.length !== CODE_LENGTH || submitting} className={`${PRIMARY_BUTTON} auth-field`}>
          {submitting ? (
            <>
              <InlineSpinner />
              Memeriksa Kode...
            </>
          ) : (
            "Verifikasi dan Masuk"
          )}
        </button>
      </form>

      <div className="flex flex-col items-center gap-1 text-center text-xs text-stone">
        <button type="button" onClick={() => setUseBackup(true)} disabled={submitting} className={INLINE_LINK}>
          Pakai kode cadangan
        </button>
        <Link href={`/login/otp/pemulihan?next=${encodeURIComponent(next)}`} className={INLINE_LINK}>
          Tidak punya kode cadangan? Pulihkan lewat email
        </Link>
      </div>

      <SignOutButton disabled={submitting} />
    </div>
  );
}
