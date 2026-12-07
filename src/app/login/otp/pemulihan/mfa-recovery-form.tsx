"use client";

import React, { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ErrorStatePanel } from "@/components/ui/state-views";
import { ErrorAlert, INLINE_LINK, InlineSpinner, PRIMARY_BUTTON, SECONDARY_BUTTON } from "../../auth-ui";
import { CODE_LENGTH, formatCooldown } from "../../email-code-input";
import { OneTimeCodeField } from "../../one-time-code-field";
import { BackupCodeForm } from "../backup-code-form";
import { postJson } from "../client-api";
import { SignOutButton } from "../sign-out-button";

const ERROR_ID = "mfa-recovery-error";
const HINT_ID = "mfa-recovery-hint";

export type RecoveryView =
  | { state: "none" }
  | { state: "pending"; executeAfter: string; ready: boolean }
  | { state: "admin_blocked" }
  | { state: "unavailable" };

const WHEN = new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Jakarta" });

export function formatRecoveryTime(iso: string): string {
  return `${WHEN.format(new Date(iso))} WIB`;
}

const NOTICE_CLASS =
  "auth-field rounded-md border border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] px-3 py-2 text-sm break-words text-[var(--status-safe-text)]";
const WARN_CLASS =
  "auth-field rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-3 text-sm text-[var(--status-warn-text)] [text-wrap:pretty]";

export function MfaRecoveryForm({ next, maskedEmail, initialView }: { next: string; maskedEmail: string; initialView: RecoveryView }) {
  const router = useRouter();
  const [view, setView] = useState<RecoveryView>(initialView);
  const [useBackup, setUseBackup] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const nextQuery = `?next=${encodeURIComponent(next)}`;

  if (useBackup) {
    return (
      <div className="space-y-4">
        <BackupCodeForm next={next} />
        <p className="text-center text-xs text-stone">
          <button type="button" onClick={() => setUseBackup(false)} className={INLINE_LINK}>
            Kembali ke pilihan pemulihan
          </button>
        </p>
        <SignOutButton />
      </div>
    );
  }

  const backupOffer = (
    <div className="auth-field rounded-md border border-hairline px-3.5 py-3 text-sm text-stone [text-wrap:pretty]">
      <p>
        <span className="font-semibold text-ink">Punya kode cadangan?</span> Pakai sekarang, tanpa menunggu.
      </p>
      <button type="button" onClick={() => setUseBackup(true)} className={`${SECONDARY_BUTTON} mt-2 w-full`}>
        Pakai Kode Cadangan
      </button>
    </div>
  );

  if (view.state === "unavailable") {
    return (
      <div className="space-y-4">
        <ErrorStatePanel
          title="Status pemulihan belum bisa dibaca"
          message="Layanan akun sedang tidak bisa dihubungi. Coba lagi sebentar lagi."
          onRetry={() => router.refresh()}
        />
        {backupOffer}
        <SignOutButton />
      </div>
    );
  }

  if (view.state === "admin_blocked") {
    return (
      <div className="space-y-4">
        <div className={WARN_CLASS}>
          <p className="font-mono-data text-[11px] font-bold tracking-[0.14em] uppercase">Akun admin</p>
          <p className="mt-1">
            Demi keamanan, akun admin tidak bisa dipulihkan lewat email. Pakai kode cadangan, atau minta admin lain mereset
            authenticator Anda dari halaman Manajemen User.
          </p>
        </div>
        {backupOffer}
        <p className="text-center text-xs text-stone">
          <Link href={`/login/otp${nextQuery}`} className={INLINE_LINK}>
            Kembali ke kode authenticator
          </Link>
        </p>
        <SignOutButton />
      </div>
    );
  }

  if (view.state === "pending") {
    return (
      <ScheduledRecovery
        view={view}
        maskedEmail={maskedEmail}
        next={next}
        onGone={(message) => {
          setNotice(message);
          setView({ state: "none" });
        }}
      />
    );
  }

  return (
    <EmailRecovery
      next={next}
      maskedEmail={maskedEmail}
      notice={notice}
      backupOffer={backupOffer}
      onScheduled={(executeAfter) => setView({ state: "pending", executeAfter, ready: false })}
    />
  );
}

function ScheduledRecovery({
  view,
  maskedEmail,
  next,
  onGone,
}: {
  view: { executeAfter: string; ready: boolean };
  maskedEmail: string;
  next: string;
  onGone: (message: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"complete" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);

  function showError(message: string) {
    setError(message);
    setErrorKey((key) => key + 1);
  }

  async function complete() {
    setBusy("complete");
    setError(null);
    try {
      const result = await postJson("/api/auth/mfa/recover/complete");
      if (result.ok) {
        router.replace(`/login/otp/daftar?next=${encodeURIComponent(next)}`);
        return;
      }
      if (result.status === 401) {
        router.replace("/login");
        return;
      }
      if (result.body.error?.code === "RECOVERY_NOT_FOUND") {
        onGone("Tidak ada pemulihan yang terjadwal lagi. Jika bukan Anda yang membatalkannya, segera ganti kata sandi.");
        return;
      }
      showError(result.body.error?.message ?? "Pemulihan belum bisa diselesaikan. Coba lagi.");
    } catch {
      showError("Koneksi terputus. Periksa jaringan lalu coba lagi.");
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    setBusy("cancel");
    setError(null);
    try {
      const result = await postJson("/api/auth/mfa/recover/cancel");
      if (result.ok || result.body.error?.code === "RECOVERY_NOT_FOUND") {
        onGone("Pemulihan dibatalkan. Authenticator lama tetap aktif.");
        return;
      }
      if (result.status === 401) {
        router.replace("/login");
        return;
      }
      showError(result.body.error?.message ?? "Pemulihan belum bisa dibatalkan. Coba lagi.");
    } catch {
      showError("Koneksi terputus. Periksa jaringan lalu coba lagi.");
    } finally {
      setBusy(null);
    }
  }

  const when = formatRecoveryTime(view.executeAfter);

  return (
    <div className="space-y-4">
      {view.ready ? (
        <div className={NOTICE_CLASS} role="status">
          <p className="font-semibold">Waktu tunggu sudah selesai.</p>
          <p className="mt-1">Tekan tombol di bawah untuk menghapus authenticator lama, lalu pasang HP baru.</p>
        </div>
      ) : (
        <div className={WARN_CLASS}>
          <p className="font-mono-data text-[11px] font-bold tracking-[0.14em] uppercase">Pemulihan dijadwalkan</p>
          <p className="mt-1">
            Authenticator lama bisa dihapus mulai <span className="font-semibold">{when}</span>. Email berisi tautan pembatalan sudah
            dikirim ke <span className="font-mono-data [overflow-wrap:anywhere]">{maskedEmail}</span>.
          </p>
          <p className="mt-1">Kembali ke halaman ini setelah waktu itu untuk menyelesaikannya.</p>
        </div>
      )}

      {error ? <ErrorAlert key={errorKey} id={ERROR_ID} message={error} /> : null}

      {view.ready ? (
        <button type="button" onClick={() => void complete()} disabled={busy !== null} className={`${PRIMARY_BUTTON} auth-field`}>
          {busy === "complete" ? (
            <>
              <InlineSpinner />
              Menghapus Authenticator...
            </>
          ) : (
            "Selesaikan Pemulihan"
          )}
        </button>
      ) : (
        <button type="button" onClick={() => router.refresh()} disabled={busy !== null} className={`${SECONDARY_BUTTON} w-full`}>
          Periksa Lagi
        </button>
      )}

      <button type="button" onClick={() => void cancel()} disabled={busy !== null} className={`${SECONDARY_BUTTON} w-full`}>
        {busy === "cancel" ? (
          <>
            <InlineSpinner />
            Membatalkan...
          </>
        ) : (
          "Batalkan Pemulihan"
        )}
      </button>

      <SignOutButton disabled={busy !== null} />
    </div>
  );
}

function EmailRecovery({
  next,
  maskedEmail,
  notice: initialNotice,
  backupOffer,
  onScheduled,
}: {
  next: string;
  maskedEmail: string;
  notice: string | null;
  backupOffer: React.ReactNode;
  onScheduled: (executeAfter: string) => void;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "sending" | "confirming">("idle");
  // Separate from phase: whether a code exists for this visit decides which screen shows, busy or not.
  const [codeRequested, setCodeRequested] = useState(false);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(initialNotice);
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
  function leaveIfMisplaced(status: number, errorCode?: string): boolean {
    if (status === 401) {
      router.replace("/login");
      return true;
    }
    if (errorCode === "MFA_NOT_ENROLLED") {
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
      const result = await postJson<{ executeAfter?: string }>("/api/auth/mfa/recover/confirm", { code });
      if (leaveIfMisplaced(result.status, result.body.error?.code)) return;
      if (result.ok && result.body.executeAfter) {
        onScheduled(result.body.executeAfter);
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
        {notice ? (
          <p role="status" className={NOTICE_CLASS}>
            {notice}
          </p>
        ) : null}

        {backupOffer}

        <div className="auth-field text-sm text-stone">
          <p>Tanpa kode cadangan, kami kirim kode 6 digit ke:</p>
          {/* Own line: a long address wraps at its edge instead of splitting mid-sentence. */}
          <p className="font-mono-data mt-1 font-semibold [overflow-wrap:anywhere] text-ink">{maskedEmail}</p>
        </div>

        <div className={WARN_CLASS}>
          <p className="font-mono-data text-[11px] font-bold tracking-[0.14em] uppercase">Yang akan terjadi</p>
          <p className="mt-1">
            Setelah kode benar, pemulihan dijadwalkan. <span className="font-semibold">Authenticator lama baru dihapus 24 jam kemudian</span>,
            agar pemilik akun sempat membatalkan jika ini bukan dia. Masuk dengan kode authenticator juga membatalkannya.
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
        <p role="status" className={NOTICE_CLASS}>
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
            "Jadwalkan Pemulihan"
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
