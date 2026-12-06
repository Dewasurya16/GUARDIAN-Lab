"use client";

import styles from "@/app/dashboard/qr-phising/qr.module.css";
import { CARD, PRIMARY_BUTTON } from "@/app/dashboard/qr-phising/ui";
import { ButtonSpinner } from "@/components/ui/state-views";
import type { FoundQrCode } from "@/features/qr-phishing/use-qr-scan";

interface QrActionProps {
  codes: FoundQrCode[];
  codesNotice: string | null;
  selectedCode: number;
  onSelectCode: (index: number) => void;
  canCheck: boolean;
  checking: boolean;
  checked: boolean;
  onCheck: () => void;
}

/** The next step for the code on screen: choose between several, then check the link. */
export function QrAction({
  codes,
  codesNotice,
  selectedCode,
  onSelectCode,
  canCheck,
  checking,
  checked,
  onCheck,
}: QrActionProps) {
  if (codes.length === 0 && !canCheck) return null;
  return (
    <div className={`${CARD} space-y-3`}>
      {codes.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="mr-1 text-sm text-slate-200">
            {codesNotice}
          </p>
          <div role="group" aria-label="Pilih kode QR yang ditemukan" className="flex flex-wrap gap-2">
            {codes.map((code, index) => (
              <button
                key={code.raw}
                type="button"
                aria-pressed={selectedCode === index}
                onClick={() => onSelectCode(index)}
                className={`min-h-11 rounded-lg border px-4 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-sky-300 ${
                  selectedCode === index
                    ? "border-teal-400 bg-teal-950 text-teal-200"
                    : "border-slate-700 text-slate-300"
                }`}
              >
                Kode {index + 1}
                {code.page === null ? "" : `, halaman ${code.page}`}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {canCheck ? (
        <button
          type="button"
          data-assistant-action="run"
          data-assistant-label="Periksa reputasi tautan QR"
          disabled={checking}
          onClick={onCheck}
          className={`${PRIMARY_BUTTON} w-full`}
        >
          {checking ? <ButtonSpinner /> : null}
          {checking ? "Menelusuri pengalihan dan reputasi..." : checked ? "Periksa Ulang" : "Periksa Tautan"}
        </button>
      ) : null}
      {checking ? (
        <div aria-hidden="true" className="relative h-1 overflow-hidden rounded-full bg-slate-800">
          <span className={styles.slider} />
        </div>
      ) : null}
    </div>
  );
}
