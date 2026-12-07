import React from "react";
import Link from "next/link";
import { MFA_PAGE_PATH } from "@/lib/auth/mfa";

/** Shown to an admin whose session has not passed MFA: admin rights stay off until it does. */
export function MfaPendingBanner({ enrolled }: { enrolled: boolean }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--status-warn-border,var(--hairline))] bg-[var(--status-warn-bg,var(--surface))] px-4 py-2.5 text-sm text-[var(--status-warn-text)] sm:px-6 lg:px-8"
    >
      <p>
        <span className="font-semibold">Hak Admin belum aktif.</span>{" "}
        {enrolled
          ? "Masukkan kode MFA untuk sesi ini agar Manajemen User dan data seluruh analis dapat dibuka."
          : "Akun admin wajib MFA. Daftarkan aplikasi autentikator untuk mengaktifkan hak admin."}
      </p>
      <Link
        href={MFA_PAGE_PATH}
        className="inline-flex min-h-11 items-center rounded-md border border-current px-3 py-1.5 text-xs font-semibold"
      >
        {enrolled ? "Verifikasi MFA" : "Daftarkan MFA"}
      </Link>
    </div>
  );
}
