"use client";

import React, { useState } from "react";
import { SECONDARY_BUTTON } from "../auth-ui";

// L-shaped marks at the four corners of the QR, like a camera viewfinder.
const QR_CORNERS = [
  "left-0 top-0 rounded-tl-md border-l-2 border-t-2",
  "right-0 top-0 rounded-tr-md border-r-2 border-t-2",
  "bottom-0 left-0 rounded-bl-md border-b-2 border-l-2",
  "bottom-0 right-0 rounded-br-md border-b-2 border-r-2",
] as const;

export function QrFigure({ src }: { src: string }) {
  return (
    <figure className="auth-field flex flex-col items-center gap-1.5">
      {/* Always on white with a margin: scanners need a light quiet zone, which a dark card would remove. */}
      <div className="relative p-2.5">
        {QR_CORNERS.map((corner) => (
          <span key={corner} aria-hidden="true" className={`absolute h-5 w-5 border-terracotta ${corner}`} />
        ))}
        <div className="rounded-md bg-white p-3 ring-1 ring-hairline">
          {/* eslint-disable-next-line @next/next/no-img-element -- a one-off data: URL; next/image adds nothing here */}
          <img src={src} alt="Kode QR untuk menambahkan akun GUARDIANS ke aplikasi authenticator" width={192} height={192} className="block h-48 w-48" />
        </div>
      </div>
      <figcaption className="font-mono-data text-[11px] font-semibold tracking-[0.14em] text-stone uppercase">
        Pindai dengan aplikasi authenticator
      </figcaption>
    </figure>
  );
}

/** "JBSWY3DPEHPK3PXP" reads as "JBSW Y3DP EHPK 3PXP": easier to type by hand. Copy keeps the raw value. */
function groupSecret(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, "$1 ");
}

export function ManualKey({ secret }: { secret: string }) {
  const [copyNote, setCopyNote] = useState<string | null>(null);

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(secret);
      setCopyNote("Kunci tersalin. Tempel di aplikasi authenticator.");
    } catch {
      setCopyNote("Browser menolak menyalin. Ketik kunci di atas secara manual.");
    }
  }

  return (
    <details className="auth-field rounded-md border border-hairline bg-canvas px-3.5 py-1 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta">
        Tidak bisa memindai? Masukkan kunci manual
      </summary>
      <div className="space-y-2 pb-2.5">
        <p className="text-xs text-stone">Di aplikasi, pilih masukkan kunci penyiapan, isi nama akun GUARDIANS, lalu ketik kunci ini:</p>
        <p className="font-mono-data rounded border border-hairline bg-surface px-3 py-2 text-center text-base tracking-wider break-all text-ink select-all">
          {groupSecret(secret)}
        </p>
        <button type="button" onClick={() => void copySecret()} className={`${SECONDARY_BUTTON} w-full`}>
          Salin Kunci
        </button>
        {copyNote ? (
          <p role="status" className="text-xs text-stone">
            {copyNote}
          </p>
        ) : null}
      </div>
    </details>
  );
}
