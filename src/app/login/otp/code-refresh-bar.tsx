"use client";

import React, { useEffect, useState } from "react";
import { TOTP_PERIOD_SECONDS, totpSecondsLeft } from "./totp-clock";

/**
 * Shows when the code in the app changes, so a visitor with 2 seconds left waits for a fresh one.
 * Not a live region: a screen reader announcing every second would drown the form.
 */
export function CodeRefreshBar() {
  // null until mounted: the server's clock is not the visitor's, and a mismatch would break hydration.
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setLeft(totpSecondsLeft(Date.now()));
    tick();
    const id = window.setInterval(tick, 1_000);
    return () => window.clearInterval(id);
  }, []);

  const share = left === null ? 1 : left / TOTP_PERIOD_SECONDS;
  const ending = left !== null && left <= 5;

  return (
    <div className="auth-field space-y-1.5">
      <div aria-hidden="true" className="h-1 overflow-hidden rounded-sm bg-tag">
        <div
          className={`h-full origin-left transition-transform duration-1000 ease-linear motion-reduce:transition-none ${ending ? "bg-[var(--status-warn-text)]" : "bg-terracotta"}`}
          style={{ transform: `scaleX(${share})` }}
        />
      </div>
      <p className="font-mono-data text-xs text-stone tabular-nums">
        {left === null
          ? `Kode di aplikasi berganti setiap ${TOTP_PERIOD_SECONDS} detik`
          : ending
            ? `Kode berganti dalam ${left} detik. Tunggu kode baru jika belum sempat mengetik.`
            : `Kode di aplikasi berganti dalam ${left} detik`}
      </p>
    </div>
  );
}
