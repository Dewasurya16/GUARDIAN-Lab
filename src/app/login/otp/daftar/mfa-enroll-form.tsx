"use client";

import React, { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { startGuardianPageLoader } from "@/components/theme/guardian-loader-script";
import { ErrorAlert, InlineSpinner, PRIMARY_BUTTON } from "../../auth-ui";
import { CODE_LENGTH } from "../../email-code-input";
import { OneTimeCodeField } from "../../one-time-code-field";
import { BackupCodesPanel } from "../backup-codes-panel";
import { postJson } from "../client-api";
import { ManualKey, QrFigure } from "../qr-figure";
import { SignOutButton } from "../sign-out-button";

interface Enrollment {
  factorId: string;
  qrSrc: string;
  secret: string;
}

type LoadState = { phase: "loading" } | { phase: "ready"; enrollment: Enrollment } | { phase: "failed"; message: string };

const ERROR_ID = "mfa-enroll-error";
const STEPS_ID = "mfa-enroll-steps";

const ENROLL_STEPS = [
  { title: "Buka aplikasi authenticator", detail: "Google Authenticator atau aplikasi sejenis di HP Anda." },
  { title: "Pindai kode QR di bawah", detail: "Tekan tombol tambah (+), pilih pindai kode QR, arahkan kamera." },
  { title: "Ketik 6 digit GUARDIANS", detail: "Akun aktif begitu digit keenam masuk." },
] as const;

export function MfaEnrollForm({ next }: { next: string }) {
  const router = useRouter();
  const [load, setLoad] = useState<LoadState>({ phase: "loading" });
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const requested = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const requestQr = useCallback(async () => {
    setLoad({ phase: "loading" });
    setError(null);
    setCode("");
    try {
      const result = await postJson<Partial<Enrollment>>("/api/auth/mfa/enroll");
      if (result.ok && result.body.factorId && result.body.qrSrc && result.body.secret) {
        setLoad({
          phase: "ready",
          enrollment: { factorId: result.body.factorId, qrSrc: result.body.qrSrc, secret: result.body.secret },
        });
        return;
      }
      if (result.status === 401) {
        router.replace("/login");
        return;
      }
      if (result.body.error?.code === "MFA_ALREADY_ENROLLED") {
        router.replace(`/login/otp?next=${encodeURIComponent(next)}`);
        return;
      }
      setLoad({ phase: "failed", message: result.body.error?.message ?? "Kode QR belum bisa dibuat. Coba lagi." });
    } catch {
      setLoad({ phase: "failed", message: "Koneksi terputus saat membuat kode QR. Periksa jaringan lalu coba lagi." });
    }
  }, [next, router]);

  useEffect(() => {
    // StrictMode mounts twice in development; a second request would replace the QR the visitor is scanning.
    if (requested.current) return;
    requested.current = true;
    void requestQr();
  }, [requestQr]);

  function goNext() {
    startGuardianPageLoader();
    router.replace(next);
    router.refresh();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>, enrollment: Enrollment) {
    event.preventDefault();
    if (code.length !== CODE_LENGTH || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await postJson<{ backupCodes?: string[] }>("/api/auth/mfa/verify", { factorId: enrollment.factorId, code });
      if (result.ok) {
        const codes = result.body.backupCodes;
        if (Array.isArray(codes) && codes.length > 0) {
          setBackupCodes(codes);
          return;
        }
        goNext();
        return;
      }
      if (result.status === 401) {
        router.replace("/login");
        return;
      }
      setCode("");
      setError(result.body.error?.message ?? "Kode belum bisa diperiksa. Coba lagi.");
      setErrorKey((key) => key + 1);
      inputRef.current?.focus();
    } catch {
      setError("Koneksi terputus saat memeriksa kode. Periksa jaringan lalu coba lagi.");
      setErrorKey((key) => key + 1);
    } finally {
      setSubmitting(false);
    }
  }

  const enrollment = load.phase === "ready" ? load.enrollment : null;

  // The authenticator is already active here; the codes are the last step before the dashboard.
  if (backupCodes) return <BackupCodesPanel codes={backupCodes} continueLabel="Lanjut ke Dashboard" onDone={goNext} />;

  return (
    <div className="grid gap-5 md:grid-cols-2 md:gap-x-8 md:gap-y-4">
      {/* Left, top: what to do. Static, so it shows at once while the QR is still being made. */}
      <div className="space-y-3.5 md:col-start-1 md:row-start-1">
        <ol id={STEPS_ID} className="auth-field divide-y divide-hairline rounded-lg border border-hairline">
          {ENROLL_STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-3 px-3.5 py-2.5">
              <span className="font-mono-data pt-0.5 text-xs font-bold text-terracotta tabular-nums">{String(index + 1).padStart(2, "0")}</span>
              <span className="min-w-0 text-sm [text-wrap:pretty]">
                <span className="block font-semibold text-ink">{step.title}</span>
                <span className="block text-stone">{step.detail}</span>
              </span>
            </li>
          ))}
        </ol>

        {enrollment ? (
          <ManualKey secret={enrollment.secret} />
        ) : null}
      </div>

      {/* Right, both rows: the QR and the code, the part the visitor acts on. Second on phones, after the steps. */}
      <div className="space-y-3.5 md:col-start-2 md:row-span-2 md:row-start-1">
        {load.phase === "loading" ? (
          <div role="status" className="auth-field flex flex-col items-center gap-3">
            <span aria-hidden="true" className="block h-48 w-48 animate-pulse rounded-md border border-hairline bg-tag motion-reduce:animate-none" />
            <span className="flex items-center text-sm text-stone">
              <InlineSpinner />
              Menyiapkan kode QR...
            </span>
          </div>
        ) : null}

        {load.phase === "failed" ? (
          <>
            <ErrorAlert id={ERROR_ID} message={load.message} />
            <button type="button" onClick={() => void requestQr()} className={`${PRIMARY_BUTTON} auth-field`}>
              Buat Ulang Kode QR
            </button>
          </>
        ) : null}

        {enrollment ? (
          <>
            <QrFigure src={enrollment.qrSrc} />

            <form onSubmit={(event) => void handleSubmit(event, enrollment)} className="space-y-3.5" noValidate>
              <OneTimeCodeField
                id="mfa-code"
                label="Kode dari Aplikasi"
                value={code}
                onChange={setCode}
                disabled={submitting}
                describedBy={error ? `${STEPS_ID} ${ERROR_ID}` : STEPS_ID}
                invalid={Boolean(error)}
                inputRef={inputRef}
                autoSubmit
              />

              {error ? <ErrorAlert key={errorKey} id={ERROR_ID} message={error} /> : null}

              <button type="submit" disabled={code.length !== CODE_LENGTH || submitting} className={`${PRIMARY_BUTTON} auth-field`}>
                {submitting ? (
                  <>
                    <InlineSpinner />
                    Mengaktifkan...
                  </>
                ) : (
                  "Aktifkan dan Masuk"
                )}
              </button>
            </form>
          </>
        ) : null}
      </div>

      {/* Left, bottom: the fine print and the way out, level with the submit button on wide screens. */}
      <div className="space-y-3.5 md:col-start-1 md:row-start-2 md:self-end">
        <p className="auth-field text-xs text-stone [text-wrap:pretty]">
          Google Authenticator menyimpan cadangan kode di akun Google Anda, jadi keamanannya ikut bergantung pada akun Google
          itu. Untuk akun admin, aplikasi yang menyimpan kode hanya di HP lebih kuat.
        </p>
        <SignOutButton disabled={submitting} />
      </div>
    </div>
  );
}
