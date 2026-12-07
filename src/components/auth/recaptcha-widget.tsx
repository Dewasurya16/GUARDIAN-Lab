"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "@/components/theme/theme-provider";

const RECAPTCHA_CALLBACK_NAME = "__guardiansRecaptchaOnLoad";
const RECAPTCHA_SCRIPT_ID = "guardians-google-recaptcha-script";
const RECAPTCHA_SCRIPT_SRC =
  `https://www.google.com/recaptcha/api.js?render=explicit&hl=id&onload=${RECAPTCHA_CALLBACK_NAME}`;

interface GrecaptchaApi {
  render: (
    container: HTMLElement,
    parameters: {
      sitekey: string;
      theme?: "light" | "dark";
      size?: "normal" | "compact";
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => number;
  reset: (widgetId?: number) => void;
}

declare global {
  interface Window {
    grecaptcha?: GrecaptchaApi;
    [RECAPTCHA_CALLBACK_NAME]?: () => void;
  }
}

let scriptPromise: Promise<GrecaptchaApi> | null = null;

function loadRecaptchaApi(): Promise<GrecaptchaApi> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("reCAPTCHA requires a browser environment."));
  }

  if (window.grecaptcha && typeof window.grecaptcha.render === "function") {
    return Promise.resolve(window.grecaptcha);
  }

  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise<GrecaptchaApi>((resolve, reject) => {
    const fail = (reason: string) => {
      scriptPromise = null;
      document.getElementById(RECAPTCHA_SCRIPT_ID)?.remove();
      reject(new Error(reason));
    };

    const timeoutId = window.setTimeout(() => {
      fail("Waktu muat skrip Google reCAPTCHA habis.");
    }, 12_000);

    window[RECAPTCHA_CALLBACK_NAME] = () => {
      window.clearTimeout(timeoutId);
      if (window.grecaptcha && typeof window.grecaptcha.render === "function") {
        resolve(window.grecaptcha);
      } else {
        fail("API Google reCAPTCHA tidak tersedia setelah skrip dimuat.");
      }
    };

    const existing = document.getElementById(RECAPTCHA_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("error", () => {
        window.clearTimeout(timeoutId);
        fail("Gagal memuat skrip Google reCAPTCHA.");
      });
      return;
    }

    const script = document.createElement("script");
    script.id = RECAPTCHA_SCRIPT_ID;
    script.src = RECAPTCHA_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      window.clearTimeout(timeoutId);
      fail("Gagal memuat skrip Google reCAPTCHA.");
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export interface RecaptchaWidgetProps {
  siteKey: string;
  resetSignal: number;
  disabled?: boolean;
  onTokenChange: (token: string | null) => void;
}

type WidgetState = "loading" | "ready" | "error";

export function RecaptchaWidget({
  siteKey,
  resetSignal,
  disabled = false,
  onTokenChange,
}: RecaptchaWidgetProps) {
  const { theme, mounted } = useTheme();
  const widgetTheme: "light" | "dark" = theme === "dark" ? "dark" : "light";

  const slotRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<number | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  onTokenChangeRef.current = onTokenChange;

  const [status, setStatus] = useState<WidgetState>("loading");
  const [errorReason, setErrorReason] = useState<"script" | "widget" | null>(null);
  const [expiredNotice, setExpiredNotice] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    if (!mounted) {
      return;
    }

    let cancelled = false;
    const slot = slotRef.current;

    setStatus("loading");
    setErrorReason(null);
    setExpiredNotice(false);
    onTokenChangeRef.current(null);

    loadRecaptchaApi()
      .then((grecaptcha) => {
        if (cancelled || !slot) {
          return;
        }
        const mountEl = document.createElement("div");
        slot.replaceChildren(mountEl);

        const id = grecaptcha.render(mountEl, {
          sitekey: siteKey,
          theme: widgetTheme,
          size: "normal",
          callback: (token: string) => {
            setExpiredNotice(false);
            setErrorReason(null);
            onTokenChangeRef.current(token);
          },
          "expired-callback": () => {
            setExpiredNotice(true);
            onTokenChangeRef.current(null);
          },
          "error-callback": () => {
            setErrorReason("widget");
            setStatus("error");
            onTokenChangeRef.current(null);
          },
        });

        widgetIdRef.current = id;
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) {
          setErrorReason("script");
          setStatus("error");
          onTokenChangeRef.current(null);
        }
      });

    return () => {
      cancelled = true;
      widgetIdRef.current = null;
      if (slot) {
        slot.replaceChildren();
      }
    };
  }, [mounted, siteKey, widgetTheme, reloadCount]);

  useEffect(() => {
    if (resetSignal === 0) {
      return;
    }
    if (
      widgetIdRef.current !== null &&
      typeof window !== "undefined" &&
      window.grecaptcha &&
      typeof window.grecaptcha.reset === "function"
    ) {
      try {
        window.grecaptcha.reset(widgetIdRef.current);
      } catch {
        // Ignore reset race if widget unmounted during navigation.
      }
    }
    setExpiredNotice(false);
    onTokenChangeRef.current(null);
  }, [resetSignal]);

  function handleRetry() {
    scriptPromise = null;
    setReloadCount((count) => count + 1);
  }

  return (
    <div className="space-y-1.5">
      <p className="block text-sm font-semibold text-ink">
        Verifikasi Keamanan
      </p>

      <div
        className={`relative rounded-md border border-hairline bg-canvas px-3 py-2.5 transition-opacity ${
          disabled ? "pointer-events-none opacity-60" : ""
        }`}
      >
        {status === "loading" ? (
          <div
            role="status"
            aria-live="polite"
            className="flex h-[78px] w-full items-center justify-center gap-2.5 text-xs text-stone"
          >
            <span
              aria-hidden="true"
              className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-terracotta border-t-transparent"
            />
            <span>Memuat verifikasi Google reCAPTCHA...</span>
          </div>
        ) : null}

        {status === "error" ? (
          <div
            role="alert"
            className="flex min-h-[78px] flex-col items-start justify-center gap-2 text-xs text-[var(--status-danger-text)]"
          >
            <p className="leading-relaxed">
              {errorReason === "widget"
                ? "Google reCAPTCHA menolak memuat widget untuk domain ini. Pastikan domain aktif (termasuk localhost dan 127.0.0.1 untuk lokal) sudah terdaftar di Google reCAPTCHA Admin."
                : "Widget Google reCAPTCHA gagal dimuat. Periksa koneksi internet atau pemblokir skrip browser Anda."}
            </p>
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex min-h-11 items-center rounded-md border border-hairline bg-surface px-3.5 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-tag focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
            >
              Muat Ulang CAPTCHA
            </button>
          </div>
        ) : null}

        <div
          className={`flex justify-center overflow-hidden sm:justify-start ${
            status === "ready" ? "min-h-[78px]" : "hidden"
          }`}
        >
          <div
            ref={slotRef}
            className="origin-top max-[390px]:scale-[0.92]"
          />
        </div>
      </div>

      {expiredNotice ? (
        <p role="status" className="text-xs text-[var(--status-warn-text)]">
          Verifikasi kedaluwarsa. Centang ulang kotak reCAPTCHA untuk melanjutkan.
        </p>
      ) : null}
    </div>
  );
}
