"use client";

import { useCallback, useEffect, useState } from "react";
import { MAX_OFFICIAL_DOMAINS, normalizeDomain } from "@/features/qr-phishing/lookalike";

const STORAGE_KEY = "guardians-qr-official-domains";
const API = "/api/modules/qr-phising/domains";

export interface OfficialDomain {
  domain: string;
  canRemove: boolean;
}

type ApiBody = { data?: unknown; error?: { code?: string; message?: string } } | null;

function readLocal(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored)
      ? stored.filter((item): item is string => typeof item === "string").slice(0, MAX_OFFICIAL_DOMAINS)
      : [];
  } catch {
    return [];
  }
}

function writeLocal(domains: string[]): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(domains));
    return true;
  } catch {
    return false;
  }
}

async function callApi(method: "GET" | "POST" | "DELETE", domain?: string) {
  const response = await fetch(API, {
    method,
    cache: "no-store",
    ...(domain ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ domain }) } : {}),
  });
  return { ok: response.ok, body: (await response.json().catch(() => null)) as ApiBody };
}

/**
 * Genuine domains shared by the team. Until the database table exists (or while it
 * cannot be reached) the list lives in this browser instead.
 */
export function useOfficialDomains() {
  const [mode, setMode] = useState<"loading" | "team" | "local">("loading");
  const [team, setTeam] = useState<OfficialDomain[]>([]);
  const [local, setLocal] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLocal(readLocal());
    try {
      const { ok, body } = await callApi("GET");
      if (ok && Array.isArray(body?.data)) {
        setTeam(body.data as OfficialDomain[]);
        setMode("team");
        setLoadFailed(false);
        return;
      }
      const missing = body?.error?.code === "MIGRATION_REQUIRED";
      setLoadFailed(!missing);
      if (!missing) setProblem(body?.error?.message ?? "Daftar tim gagal dimuat.");
    } catch {
      setLoadFailed(true);
      setProblem("Koneksi terputus saat memuat daftar tim.");
    }
    setMode("local");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveLocal = useCallback((next: string[]) => {
    setLocal(next);
    setProblem(writeLocal(next) ? null : "Browser menolak menyimpan. Daftar hilang saat halaman ditutup.");
  }, []);

  const changeTeam = useCallback(
    async (method: "POST" | "DELETE", domain: string): Promise<boolean> => {
      setBusy(true);
      setProblem(null);
      try {
        const { ok, body } = await callApi(method, domain);
        if (!ok) {
          setProblem(body?.error?.message ?? "Perubahan daftar tim gagal.");
          return false;
        }
        await load();
        return true;
      } catch {
        setProblem("Koneksi terputus. Daftar tim belum berubah.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  const add = useCallback(
    async (input: string): Promise<boolean> => {
      const domain = normalizeDomain(input);
      if (!domain) {
        setProblem("Isi domain yang valid, misalnya instansi.go.id.");
        return false;
      }
      if (mode === "team") return changeTeam("POST", domain);
      if (local.length >= MAX_OFFICIAL_DOMAINS && !local.includes(domain)) {
        setProblem(`Daftar maksimal ${MAX_OFFICIAL_DOMAINS} domain.`);
        return false;
      }
      saveLocal(local.includes(domain) ? local : [...local, domain]);
      return true;
    },
    [mode, local, changeTeam, saveLocal],
  );

  const remove = useCallback(
    async (domain: string) => {
      if (mode === "team") await changeTeam("DELETE", domain);
      else saveLocal(local.filter((item) => item !== domain));
    },
    [mode, local, changeTeam, saveLocal],
  );

  /** Entries saved in this browser that the team list does not have yet. */
  const unshared = mode === "team" ? local.filter((item) => !team.some((entry) => entry.domain === item)) : [];

  async function shareLocal() {
    for (const domain of unshared) {
      if (!(await changeTeam("POST", domain))) return;
    }
    saveLocal([]);
  }

  const domains: OfficialDomain[] =
    mode === "team" ? team : local.map((domain) => ({ domain, canRemove: true }));

  return { mode, domains, unshared, problem, loadFailed, busy, add, remove, shareLocal, reload: load };
}

export type OfficialDomainList = ReturnType<typeof useOfficialDomains>;
