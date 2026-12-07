"use client";

import React, { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ErrorAlert, INPUT, InlineSpinner, LABEL, PRIMARY_BUTTON } from "../auth-ui";
import { postJson } from "./client-api";

const HINT_ID = "backup-code-hint";
const ERROR_ID = "backup-code-error";

/** Enough room for "ABCDE-FGHJK" and a stray space; the server does the real format check. */
const MAX_INPUT = 14;

export function BackupCodeForm({ next }: { next: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const filled = code.replace(/[\s-]/g, "").length === 10;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!filled || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await postJson("/api/auth/mfa/backup/redeem", { code });
      if (result.ok || result.body.error?.code === "MFA_NOT_ENROLLED") {
        router.replace(`/login/otp/daftar?next=${encodeURIComponent(next)}`);
        return;
      }
      if (result.status === 401) {
        router.replace("/login");
        return;
      }
      setError(result.body.error?.message ?? "Kode cadangan belum bisa diperiksa. Coba lagi.");
      setErrorKey((key) => key + 1);
      inputRef.current?.focus();
    } catch {
      setError("Koneksi terputus saat memeriksa kode. Periksa jaringan lalu coba lagi.");
      setErrorKey((key) => key + 1);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
      <div className="auth-field">
        <label htmlFor="backup-code" className={LABEL}>
          Kode Cadangan
        </label>
        <input
          ref={inputRef}
          id="backup-code"
          name="backup-code"
          type="text"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase().slice(0, MAX_INPUT))}
          disabled={submitting}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="ABCDE-FGHJK"
          aria-describedby={error ? `${HINT_ID} ${ERROR_ID}` : HINT_ID}
          aria-invalid={Boolean(error)}
          className={`${INPUT} font-mono-data tracking-widest`}
        />
        <p id={HINT_ID} className="mt-1.5 text-xs text-stone [text-wrap:pretty]">
          Satu kode dari daftar yang Anda simpan saat memasang authenticator. Setelah kode diterima, authenticator lama dihapus dan
          Anda memindai kode QR baru.
        </p>
      </div>

      {error ? <ErrorAlert key={errorKey} id={ERROR_ID} message={error} /> : null}

      <button type="submit" disabled={!filled || submitting} className={`${PRIMARY_BUTTON} auth-field`}>
        {submitting ? (
          <>
            <InlineSpinner />
            Memeriksa Kode...
          </>
        ) : (
          "Pakai Kode Cadangan"
        )}
      </button>
    </form>
  );
}
