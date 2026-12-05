"use client";

import { askNaraToSay } from "./nara/events";

/**
 * Asks Dian to read this page in plain words, then she keeps listening for questions. The text is built when pressed,
 * so it is always what the screen shows at that moment.
 */
export function AskDianButton({
  text,
  disabled = false,
  className = "",
}: {
  text: () => string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => askNaraToSay(text())}
      disabled={disabled}
      className={`btn-editorial-secondary inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-4 py-2 text-xs font-bold tracking-[0.12em] uppercase transition disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="h-3.5 w-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      >
        <path d="M3 6v4M6 4v8M9 2.5v11M12 5v6" />
      </svg>
      Tanya Dian
    </button>
  );
}
