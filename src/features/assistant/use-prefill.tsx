"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PREFILL_FLAG } from "./catalog";

/**
 * Apply form values the AI Assistant put in the URL (?assistant=1&field=value). Values are only
 * placed in inputs; nothing is submitted. Returns true when a prefill was applied (for the notice).
 */
export function useAssistantPrefill(apply: (params: URLSearchParams) => void): boolean {
  const searchParams = useSearchParams();
  const [applied, setApplied] = useState(false);
  const last = useRef<string | null>(null);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    const key = searchParams.toString();
    if (searchParams.get(PREFILL_FLAG) !== "1" || last.current === key) return;
    last.current = key;
    applyRef.current(new URLSearchParams(key));
    setApplied(true);
  }, [searchParams]);
  return applied;
}

export function PrefillNotice({ show }: { show: boolean }) {
  if (!show) return null;
  return <p role="status" className="rounded-xl border border-teal-400/30 bg-teal-400/5 px-4 py-3 text-sm text-teal-200">
    ✦ Formulir diisi oleh AI Assistant. Periksa isian, lalu jalankan analisis sendiri.
  </p>;
}
