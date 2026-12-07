"use client";

import React from "react";
import { CASE_REF_MAX, PURPOSE_MAX, type IdentityJustification } from "@/features/identity-osint/justification";

const control =
  "min-h-11 rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none";

interface IdentityBasisFieldsProps {
  caseRef: string;
  purpose: string;
  onCaseRefChange: (value: string) => void;
  onPurposeChange: (value: string) => void;
  disabled: boolean;
}

/** Case reference and purpose: required for every identity search, recorded in the audit log and history. */
export function IdentityBasisFields({ caseRef, purpose, onCaseRefChange, onPurposeChange, disabled }: IdentityBasisFieldsProps) {
  return (
    <fieldset className="space-y-3 rounded-md border border-hairline p-3.5">
      <legend className="px-1 text-xs font-bold text-ink">Dasar pencarian (wajib)</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1.5 text-xs font-semibold text-ink">
          <span>Nomor kasus / surat tugas</span>
          <input
            value={caseRef}
            onChange={(e) => onCaseRefChange(e.target.value)}
            maxLength={CASE_REF_MAX}
            required
            disabled={disabled}
            autoComplete="off"
            className={`${control} font-mono-data block w-full`}
            placeholder="contoh: SPRIN/012/XII/2026"
          />
        </label>
        <label className="space-y-1.5 text-xs font-semibold text-ink sm:col-span-2">
          <span>Tujuan pencarian</span>
          <input
            value={purpose}
            onChange={(e) => onPurposeChange(e.target.value)}
            maxLength={PURPOSE_MAX}
            required
            disabled={disabled}
            autoComplete="off"
            className={`${control} block w-full`}
            placeholder="contoh: verifikasi akun yang dilaporkan dalam aduan penipuan"
          />
        </label>
      </div>
      <p className="text-xs text-stone">
        Dicatat di log audit dan riwayat, serta tampil di laporan. Data pribadi pihak lain hanya boleh
        ditelusuri untuk tujuan yang sah dan terbatas pada kasus ini.
      </p>
    </fieldset>
  );
}

export function IdentityBasisNote({ justification }: { justification: IdentityJustification }) {
  return (
    <p className="rounded-md border border-hairline bg-surface px-4 py-2.5 text-xs text-stone">
      <span className="font-semibold text-ink">Dasar pencarian:</span> kasus{" "}
      <span className="font-mono-data text-ink">{justification.caseRef}</span> · tujuan: {justification.purpose}
    </p>
  );
}
