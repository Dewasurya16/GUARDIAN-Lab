"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ErrorAlert, INLINE_LINK, InlineSpinner, PRIMARY_BUTTON } from "../../auth-ui";
import { postJson } from "../client-api";

type Phase =
  | { step: "reading" }
  | { step: "missing" }
  | { step: "ready"; token: string }
  | { step: "cancelling"; token: string }
  | { step: "done" }
  | { step: "failed"; token: string | null; message: string };

/** The token sits in the fragment (#token=...), which never reaches the server or a Referer header. */
export function readTokenFromHash(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

export function CancelRecoveryForm() {
  const [phase, setPhase] = useState<Phase>({ step: "reading" });

  useEffect(() => {
    const token = readTokenFromHash(window.location.hash);
    // Out of the address bar and history, so a shared screenshot or a back button does not carry it.
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    setPhase(token ? { step: "ready", token } : { step: "missing" });
  }, []);

  async function cancel(token: string) {
    setPhase({ step: "cancelling", token });
    try {
      const result = await postJson("/api/auth/mfa/recover/cancel", { token });
      if (result.ok) {
        setPhase({ step: "done" });
        return;
      }
      // A used token cannot be tried again; anything else (rate limit, outage) can.
      const retry = result.body.error?.code === "RECOVERY_NOT_FOUND" ? null : token;
      setPhase({ step: "failed", token: retry, message: result.body.error?.message ?? "Pemulihan belum bisa dibatalkan. Coba lagi." });
    } catch {
      setPhase({ step: "failed", token, message: "Koneksi terputus. Periksa jaringan lalu coba lagi." });
    }
  }

  if (phase.step === "reading") {
    return (
      <p role="status" className="auth-field flex items-center text-sm text-stone">
        <InlineSpinner />
        Membaca tautan...
      </p>
    );
  }

  if (phase.step === "missing") {
    return (
      <div className="space-y-4">
        <ErrorAlert id="cancel-recovery-error" message="Tautan pembatalan tidak lengkap. Buka lagi tautan dari email, tanpa mengubahnya." />
        <p className="text-center text-xs text-stone">
          <Link href="/login" className={INLINE_LINK}>
            Ke halaman masuk
          </Link>
        </p>
      </div>
    );
  }

  if (phase.step === "done") {
    return (
      <div className="space-y-4">
        <div
          role="status"
          className="auth-field rounded-md border border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] px-3.5 py-3 text-sm text-[var(--status-safe-text)] [text-wrap:pretty]"
        >
          <p className="font-semibold">Pemulihan dibatalkan.</p>
          <p className="mt-1">Authenticator Anda tetap aktif. Jika bukan Anda yang meminta pemulihan, segera ganti kata sandi dan beri tahu Admin SOC.</p>
        </div>
        <p className="text-center text-xs text-stone">
          <Link href="/login" className={INLINE_LINK}>
            Ke halaman masuk
          </Link>
        </p>
      </div>
    );
  }

  const token = phase.token;
  const cancelling = phase.step === "cancelling";

  return (
    <div className="space-y-4">
      <div className="auth-field rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-3 text-sm text-[var(--status-warn-text)] [text-wrap:pretty]">
        <p>
          Seseorang memasukkan kode pemulihan email untuk akun Anda. Jika itu bukan Anda, batalkan sekarang: authenticator Anda tetap
          aktif dan tidak ada yang dihapus.
        </p>
      </div>

      {phase.step === "failed" ? <ErrorAlert id="cancel-recovery-error" message={phase.message} /> : null}

      {token ? (
        <button type="button" onClick={() => void cancel(token)} disabled={cancelling} className={`${PRIMARY_BUTTON} auth-field`}>
          {cancelling ? (
            <>
              <InlineSpinner />
              Membatalkan...
            </>
          ) : (
            "Batalkan Pemulihan"
          )}
        </button>
      ) : null}

      <p className="text-center text-xs text-stone">
        <Link href="/login" className={INLINE_LINK}>
          Ke halaman masuk
        </Link>
      </p>
    </div>
  );
}
