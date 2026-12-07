import React, { useState, type Ref } from "react";
import { LABEL } from "./auth-ui";
import { CODE_LENGTH, sanitizeCodeInput } from "./email-code-input";

interface OneTimeCodeFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  describedBy?: string;
  invalid?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  /** Submit the surrounding form when the sixth digit arrives. Leave off where submitting destroys something. */
  autoSubmit?: boolean;
}

const SLOTS = Array.from({ length: CODE_LENGTH }, (_, index) => index);

/**
 * The one field every 6-digit code screen uses. Six boxes are drawn, but there is one real input laid over
 * them: six inputs break paste, screen readers and the phone's own code autofill. No maxLength: the browser
 * would cut a pasted "123 456" to five digits before onChange sees it, so the value is capped after
 * separators are removed instead.
 */
export function OneTimeCodeField({ id, label, value, onChange, disabled, describedBy, invalid, inputRef, autoSubmit }: OneTimeCodeFieldProps) {
  const [focused, setFocused] = useState(false);
  const activeSlot = Math.min(value.length, CODE_LENGTH - 1);

  return (
    <div className="auth-field">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className={`relative mt-1.5 ${disabled ? "opacity-60" : ""}`}>
        <div aria-hidden="true" className="flex items-center gap-1.5 sm:gap-2">
          {SLOTS.map((index) => {
            const digit = value[index];
            const active = focused && !disabled && index === activeSlot;
            const tone = invalid
              ? "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]"
              : active
                ? "border-terracotta bg-surface text-ink ring-1 ring-terracotta"
                : digit
                  ? "border-stone/60 bg-surface text-ink"
                  : "border-hairline bg-canvas text-ink";
            return (
              <React.Fragment key={index}>
                {index === CODE_LENGTH / 2 ? <span className="h-px w-2 shrink-0 bg-stone/60 sm:w-3" /> : null}
                <div
                  data-slot={index}
                  data-invalid={invalid ? "true" : undefined}
                  className={`font-mono-data flex h-12 min-w-0 flex-1 items-center justify-center rounded-md border text-xl font-semibold tabular-nums transition-colors duration-150 sm:h-14 sm:text-2xl ${tone}`}
                >{digit ?? (active && !digit ? <span className="otp-caret block h-6 w-0.5 bg-terracotta" /> : null)}</div>
              </React.Fragment>
            );
          })}
        </div>
        <input
          ref={inputRef}
          id={id}
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          required
          disabled={disabled}
          value={value}
          onChange={(event) => {
            const next = sanitizeCodeInput(event.target.value);
            onChange(next);
            // Only on the step to six digits, so a rejected code left in the boxes is never resent by itself.
            const form = event.currentTarget.form;
            if (autoSubmit && form && next.length === CODE_LENGTH && value.length !== CODE_LENGTH) {
              // After React has rendered the new value, so the form's submit handler sees all six digits.
              window.setTimeout(() => form.requestSubmit(), 0);
            }
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-describedby={describedBy}
          aria-invalid={invalid ? true : undefined}
          className="peer absolute inset-0 h-full w-full cursor-text rounded-md bg-transparent text-base text-transparent caret-transparent opacity-0 outline-none disabled:cursor-not-allowed"
        />
        {/* The input is invisible, so the keyboard focus ring is drawn around the boxes instead. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-1 rounded-lg outline-2 outline-offset-0 outline-terracotta peer-focus-visible:outline"
        />
      </div>
    </div>
  );
}
