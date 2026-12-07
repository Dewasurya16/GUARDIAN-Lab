"use client";

import React, { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { apiResultNeedsStepUp } from "@/components/auth/step-up";
import { useStepUp } from "@/components/auth/step-up-dialog";
import { ButtonSpinner, ErrorStatePanel } from "@/components/ui/state-views";
import { ErrorAlert, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/app/login/auth-ui";
import { CODE_LENGTH } from "@/app/login/email-code-input";
import { OneTimeCodeField } from "@/app/login/one-time-code-field";
import { postJson } from "@/app/login/otp/client-api";
import { BackupCodesPanel } from "@/app/login/otp/backup-codes-panel";
import { ManualKey, QrFigure } from "@/app/login/otp/qr-figure";

interface SecurityClientProps {
  simulation: boolean;
  /** The verified authenticator; null in simulation or when it could not be read. */
  authenticator: { addedAt: string | null } | null;
  loadFailed: boolean;
  /** Unused backup codes; null when the count could not be read. */
  backupCodesRemaining: number | null;
}

type BackupPhase = { step: "idle" } | { step: "generating" } | { step: "show"; codes: string[] };

interface Replacement {
  factorId: string;
  qrSrc: string;
  secret: string;
}

type Phase =
  | { step: "idle" }
  | { step: "confirm" }
  | { step: "loading" }
  | { step: "ready"; replacement: Replacement }
  | { step: "done" };

const ERROR_ID = "replace-error";
const HINT_ID = "replace-hint";
const SELF = "/dashboard/keamanan";

function formatAddedAt(iso: string | null): string {
  if (!iso) return "Tanggal pemasangan tidak tercatat.";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Tanggal pemasangan tidak tercatat.";
  return `Dipasang ${date.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" })} WIB`;
}

export function SecurityClient({ simulation, authenticator, loadFailed, backupCodesRemaining }: SecurityClientProps) {
  const router = useRouter();
  const stepUp = useStepUp();
  const [backup, setBackup] = useState<BackupPhase>({ step: "idle" });
  const [backupError, setBackupError] = useState<string | null>(null);

  async function generateBackupCodes() {
    setBackup({ step: "generating" });
    setBackupError(null);
    try {
      const result = await stepUp.run(() => postJson<{ backupCodes?: string[] }>("/api/auth/mfa/backup-codes"), apiResultNeedsStepUp);
      if (leaveIfSignedOut(result.status)) return;
      const codes = result.body.backupCodes;
      if (result.ok && Array.isArray(codes) && codes.length > 0) {
        setBackup({ step: "show", codes });
        return;
      }
      setBackup({ step: "idle" });
      setBackupError(result.body.error?.message ?? "Kode cadangan belum bisa dibuat. Coba lagi.");
    } catch {
      setBackup({ step: "idle" });
      setBackupError("Koneksi terputus saat membuat kode cadangan. Periksa jaringan lalu coba lagi.");
    }
  }

  function finishBackupCodes() {
    setBackup({ step: "idle" });
    router.refresh();
  }
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  function showError(message: string) {
    setError(message);
    setErrorKey((key) => key + 1);
  }

  /** A 401 means the session ended: this page is the wrong place now. */
  function leaveIfSignedOut(status: number): boolean {
    if (status !== 401) return false;
    router.replace(`/login?next=${encodeURIComponent(SELF)}`);
    return true;
  }

  async function startReplacement() {
    setPhase({ step: "loading" });
    setError(null);
    setCode("");
    try {
      const result = await stepUp.run(() => postJson<Partial<Replacement>>("/api/auth/mfa/replace/start"), apiResultNeedsStepUp);
      if (leaveIfSignedOut(result.status)) return;
      const { factorId, qrSrc, secret } = result.body;
      if (result.ok && factorId && qrSrc && secret) {
        setPhase({ step: "ready", replacement: { factorId, qrSrc, secret } });
        return;
      }
      setPhase({ step: "confirm" });
      showError(result.body.error?.message ?? "Kode QR belum bisa dibuat. Coba lagi.");
    } catch {
      setPhase({ step: "confirm" });
      showError("Koneksi terputus saat membuat kode QR. Periksa jaringan lalu coba lagi.");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>, replacement: Replacement) {
    event.preventDefault();
    if (code.length !== CODE_LENGTH || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await postJson("/api/auth/mfa/replace/confirm", { factorId: replacement.factorId, code });
      if (result.ok) {
        setPhase({ step: "done" });
        // Supabase already ended every session when the old factor went; this clears the cookies too.
        await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
        router.replace("/login?reason=mfa_replaced");
        return;
      }
      if (leaveIfSignedOut(result.status)) return;
      if (result.body.error?.code === "MFA_REPLACEMENT_EXPIRED") setPhase({ step: "confirm" });
      setCode("");
      showError(result.body.error?.message ?? "Kode belum bisa diperiksa. Coba lagi.");
      inputRef.current?.focus();
    } catch {
      showError("Koneksi terputus saat memeriksa kode. Periksa jaringan lalu coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  function cancel() {
    // The pending factor stays unverified and is removed the next time a QR is made.
    setPhase({ step: "idle" });
    setError(null);
    setCode("");
  }

  let body: React.ReactNode;
  if (simulation) {
    body = (
      <p className="text-sm text-stone [text-wrap:pretty]">
        Mode simulasi lokal tidak memakai authenticator. Hubungkan Supabase untuk mengatur verifikasi dua langkah.
      </p>
    );
  } else if (loadFailed || !authenticator) {
    body = (
      <ErrorStatePanel
        title="Status authenticator belum bisa dibaca"
        message="Layanan akun sedang tidak bisa dihubungi. Muat ulang halaman ini sebentar lagi."
        onRetry={() => router.refresh()}
      />
    );
  } else if (phase.step === "idle") {
    body = (
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--status-safe-text)]" />
            Aktif
          </p>
          <p className="mt-0.5 text-sm text-stone">{formatAddedAt(authenticator.addedAt)}</p>
        </div>
        <button type="button" onClick={() => setPhase({ step: "confirm" })} className={`${SECONDARY_BUTTON} shrink-0`}>
          Ganti HP
        </button>
      </div>
    );
  } else if (phase.step === "confirm" || phase.step === "loading") {
    const loading = phase.step === "loading";
    body = (
      <div className="space-y-4">
        <div className="rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 text-sm text-[var(--status-warn-text)] [text-wrap:pretty]">
          <p className="font-mono-data text-[11px] font-bold tracking-[0.14em] uppercase">Yang akan terjadi</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>Anda memindai kode QR baru dengan HP baru. HP lama masih berlaku selama langkah ini.</li>
            <li>Setelah kode dari HP baru benar, HP lama tidak berlaku lagi dan semua sesi diakhiri, termasuk sesi ini.</li>
            <li>Anda masuk lagi, lalu memakai kode dari HP baru.</li>
          </ol>
        </div>
        {error ? <ErrorAlert key={errorKey} id={ERROR_ID} message={error} /> : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" onClick={() => void startReplacement()} disabled={loading} className={`${PRIMARY_BUTTON} sm:w-auto`}>
            {loading ? (
              <>
                <ButtonSpinner className="mr-2 h-4 w-4" />
                Menyiapkan Kode QR...
              </>
            ) : (
              "Lanjut, Tampilkan Kode QR"
            )}
          </button>
          <button type="button" onClick={cancel} disabled={loading} className={SECONDARY_BUTTON}>
            Batal
          </button>
        </div>
      </div>
    );
  } else if (phase.step === "ready") {
    const { replacement } = phase;
    body = (
      <div className="grid gap-5 md:grid-cols-2 md:gap-8">
        <div className="space-y-3.5">
          <QrFigure src={replacement.qrSrc} />
          <ManualKey secret={replacement.secret} />
        </div>
        <form onSubmit={(event) => void handleSubmit(event, replacement)} className="space-y-3.5 md:self-center" noValidate>
          <p id={HINT_ID} className="text-sm text-stone [text-wrap:pretty]">
            Di HP baru, buka aplikasi authenticator, pindai kode QR, lalu ketik 6 digit untuk GUARDIANS.
          </p>
          <OneTimeCodeField
            id="replace-code"
            label="Kode dari HP Baru"
            value={code}
            onChange={setCode}
            disabled={submitting}
            describedBy={error ? `${HINT_ID} ${ERROR_ID}` : HINT_ID}
            invalid={Boolean(error)}
            inputRef={inputRef}
            autoSubmit
          />
          {error ? <ErrorAlert key={errorKey} id={ERROR_ID} message={error} /> : null}
          <button type="submit" disabled={code.length !== CODE_LENGTH || submitting} className={PRIMARY_BUTTON}>
            {submitting ? (
              <>
                <ButtonSpinner className="mr-2 h-4 w-4" />
                Memeriksa Kode...
              </>
            ) : (
              "Aktifkan HP Baru"
            )}
          </button>
          <button type="button" onClick={cancel} disabled={submitting} className={`${SECONDARY_BUTTON} w-full`}>
            Batal, Tetap Pakai HP Lama
          </button>
        </form>
      </div>
    );
  } else {
    body = (
      <p role="status" className="flex items-center text-sm text-[var(--status-safe-text)]">
        <ButtonSpinner className="mr-2 h-4 w-4" />
        HP baru aktif. Membuka halaman masuk...
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">Akun Anda</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">Keamanan Akun</h1>
        <p className="mt-1 max-w-3xl text-sm text-stone">
          Verifikasi dua langkah melindungi akun meski kata sandi bocor. Setiap perubahan dikirim ke email Anda dan tercatat di log audit.
        </p>
      </div>

      <section aria-labelledby="authenticator-heading" className="max-w-4xl rounded-lg border border-hairline bg-surface p-5">
        <h2 id="authenticator-heading" className="mb-3 text-sm font-bold text-ink">
          Aplikasi Authenticator
        </h2>
        {body}
      </section>

      {!simulation && authenticator && !loadFailed ? (
        <section aria-labelledby="backup-codes-heading" className="max-w-4xl rounded-lg border border-hairline bg-surface p-5">
          <h2 id="backup-codes-heading" className="mb-3 text-sm font-bold text-ink">
            Kode Cadangan
          </h2>
          {backup.step === "show" ? (
            <BackupCodesPanel codes={backup.codes} continueLabel="Selesai" onDone={finishBackupCodes} />
          ) : (
            <div className="space-y-3">
              {backupCodesRemaining === 0 ? (
                <p className="rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-sm text-[var(--status-warn-text)] [text-wrap:pretty]">
                  Anda belum punya kode cadangan aktif. Buat sekarang agar tetap bisa masuk saat HP authenticator hilang.
                </p>
              ) : (
                <p className="text-sm text-stone [text-wrap:pretty]">
                  {backupCodesRemaining === null
                    ? "Jumlah kode cadangan belum bisa dibaca."
                    : `Sisa ${backupCodesRemaining} kode yang belum dipakai.`}{" "}
                  Membuat set baru langsung membatalkan semua kode lama.
                </p>
              )}
              {backupError ? <ErrorAlert id="backup-codes-error" message={backupError} /> : null}
              <button
                type="button"
                onClick={() => void generateBackupCodes()}
                disabled={backup.step === "generating"}
                className={`${SECONDARY_BUTTON} w-full sm:w-auto`}
              >
                {backup.step === "generating" ? (
                  <>
                    <ButtonSpinner className="mr-2 h-4 w-4" />
                    Membuat Kode...
                  </>
                ) : (
                  "Buat Kode Cadangan Baru"
                )}
              </button>
            </div>
          )}
        </section>
      ) : null}

      {!simulation ? (
        <p className="max-w-4xl text-xs text-stone [text-wrap:pretty]">
          HP hilang dan tidak bisa masuk? Di layar kode saat masuk, pilih &quot;Pakai kode cadangan&quot;. Tanpa kode cadangan, pilih
          pemulihan lewat email (berlaku 24 jam kemudian), atau minta Admin SOC mereset authenticator Anda.
        </p>
      ) : null}
      {stepUp.dialog}
    </div>
  );
}
