import React, { type ReactNode } from "react";

/** Class tokens and small pieces shared by the sign-in, sign-up and code steps, so every step looks the same. */
export const INPUT =
  "mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone transition-colors focus:border-terracotta focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-terracotta disabled:opacity-60";
export const PRIMARY_BUTTON =
  "inline-flex min-h-11 w-full items-center justify-center rounded-md bg-terracotta px-4 py-2.5 text-sm font-bold text-terracotta-fg transition hover:bg-terracotta-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta disabled:cursor-not-allowed disabled:bg-tag disabled:text-stone";
export const SECONDARY_BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-hairline bg-canvas px-4 py-2.5 text-sm font-semibold text-ink transition hover:border-terracotta hover:bg-tag focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta disabled:opacity-60";
export const LABEL = "block text-sm font-semibold text-ink";
export const INLINE_LINK =
  "inline-flex min-h-11 items-center font-semibold text-terracotta underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function InlineSpinner() {
  return (
    <span
      aria-hidden="true"
      className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

export function ErrorAlert({ message, id = "auth-error-msg" }: { message: string; id?: string }) {
  return (
    <p
      id={id}
      role="alert"
      className="auth-nudge rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-text)]"
    >
      {message}
    </p>
  );
}

export function Field({ children }: { children: ReactNode }) {
  return <div className="auth-field">{children}</div>;
}
