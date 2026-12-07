"use client";

import React, { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ErrorAlert, InlineSpinner, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/app/login/auth-ui";
import { OneTimeCodeField } from "@/app/login/one-time-code-field";
import { postJson } from "@/app/login/otp/client-api";
import { responseNeedsStepUp, runWithStepUp } from "./step-up";

const TITLE_ID = "step-up-title";
const DESC_ID = "step-up-desc";
const ERROR_ID = "step-up-error";

interface StepUpDialogProps {
  open: boolean;
  onVerified: () => void;
  onCancel: () => void;
}

/**
 * Native <dialog> with showModal(): the browser traps focus, makes the page behind it inert, closes on
 * Escape and returns focus to the button that opened it.
 */
export function StepUpDialog({ open, onVerified, onCancel }: StepUpDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setCode("");
      setError(null);
      dialog.showModal();
      inputRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function showError(message: string) {
    setError(message);
    setErrorKey((key) => key + 1);
    setCode("");
    inputRef.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const result = await postJson("/api/auth/mfa/verify", { code });
      if (result.ok) {
        onVerified();
        return;
      }
      if (result.status === 401) {
        showError("Sesi masuk sudah berakhir. Muat ulang halaman, lalu masuk kembali.");
        return;
      }
      showError(result.body.error?.message ?? "Kode belum bisa diperiksa. Coba lagi.");
    } catch {
      showError("Koneksi terputus. Periksa jaringan, lalu coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={TITLE_ID}
      aria-describedby={DESC_ID}
      onClose={onCancel}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-lg border border-hairline bg-surface p-0 text-ink backdrop:bg-black/50"
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4 p-5" noValidate>
        <div className="space-y-1.5">
          <h2 id={TITLE_ID} className="text-lg font-bold [text-wrap:balance]">
            Konfirmasi dengan kode authenticator
          </h2>
          <p id={DESC_ID} className="text-sm text-stone [text-wrap:pretty]">
            Tindakan ini mengubah keamanan akun. Masukkan kode 6 digit terbaru dari aplikasi authenticator Anda.
          </p>
        </div>
        <OneTimeCodeField
          id="step-up-code"
          label="Kode authenticator"
          value={code}
          onChange={setCode}
          disabled={submitting}
          describedBy={error ? `${DESC_ID} ${ERROR_ID}` : DESC_ID}
          invalid={Boolean(error)}
          inputRef={inputRef}
          autoSubmit
        />
        {error ? <ErrorAlert key={errorKey} id={ERROR_ID} message={error} /> : null}
        {/* Reversed on phones so the main action sits on top, next to the code it confirms. */}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => ref.current?.close()} className={`${SECONDARY_BUTTON} w-full sm:w-auto`}>
            Batal
          </button>
          <button type="submit" disabled={submitting || code.length !== 6} className={`${PRIMARY_BUTTON} sm:w-auto`}>
            {submitting ? <InlineSpinner /> : null}
            Konfirmasi
          </button>
        </div>
      </form>
    </dialog>
  );
}

/**
 * `run(action)` performs a sensitive request and, when the server asks for a fresh code, shows the dialog and
 * repeats the request once. Render `dialog` anywhere in the component.
 */
export function useStepUp(): {
  run: <T = Response>(action: () => Promise<T>, needsStepUp?: (result: T) => boolean | Promise<boolean>) => Promise<T>;
  dialog: ReactNode;
} {
  const [open, setOpen] = useState(false);
  const resolver = useRef<((verified: boolean) => void) | null>(null);

  // Closing the dialog fires onClose after a success too; the resolver is cleared first, so that is a no-op.
  const finish = useCallback((verified: boolean) => {
    const resolve = resolver.current;
    resolver.current = null;
    setOpen(false);
    resolve?.(verified);
  }, []);

  const requestCode = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setOpen(true);
      }),
    [],
  );

  const run = useCallback(
    <T,>(action: () => Promise<T>, needsStepUp?: (result: T) => boolean | Promise<boolean>) =>
      runWithStepUp(action, needsStepUp ?? ((result: T) => responseNeedsStepUp(result as unknown as Response)), requestCode),
    [requestCode],
  );

  return { run, dialog: <StepUpDialog open={open} onVerified={() => finish(true)} onCancel={() => finish(false)} /> };
}
