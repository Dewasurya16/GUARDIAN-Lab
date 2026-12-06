import { MAX_OFFICIAL_DOMAINS } from "@/features/qr-phishing/lookalike";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";

export interface StoredDomain {
  domain: string;
  addedBy: string;
}

/** Thrown while migration 0004 has not been applied to the database. */
export class DomainTableMissingError extends Error {
  constructor() {
    super("Tabel qr_official_domains belum dibuat. Jalankan migrasi 0004 di Supabase.");
    this.name = "DomainTableMissingError";
  }
}

// Local development without Supabase only.
const simulated = new Map<string, string>();

function fail(error: { code?: string; message: string }): never {
  if (error.code === "42P01" || error.code === "PGRST205") throw new DomainTableMissingError();
  throw new Error(error.message);
}

function inSimulation(): boolean {
  if (isSupabaseConfigured()) return false;
  if (process.env.NODE_ENV === "production") throw new DomainTableMissingError();
  return true;
}

export async function listOfficialDomains(): Promise<StoredDomain[]> {
  if (inSimulation()) return Array.from(simulated, ([domain, addedBy]) => ({ domain, addedBy }));
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("qr_official_domains")
    .select("domain, added_by")
    .order("domain")
    .limit(MAX_OFFICIAL_DOMAINS);
  if (error) fail(error);
  return (data ?? []).map((row) => ({ domain: row.domain, addedBy: row.added_by }));
}

/**
 * Same list for server callers without a browser session (the Telegram bot). The caller must already
 * have checked that the person is an active analyst, which is what the table's select policy requires.
 */
export async function listOfficialDomainsForService(): Promise<StoredDomain[]> {
  if (inSimulation()) return Array.from(simulated, ([domain, addedBy]) => ({ domain, addedBy }));
  const { data, error } = await createSupabaseAdminClient()
    .from("qr_official_domains")
    .select("domain, added_by")
    .order("domain")
    .limit(MAX_OFFICIAL_DOMAINS);
  if (error) fail(error);
  return (data ?? []).map((row) => ({ domain: row.domain, addedBy: row.added_by }));
}

/** Adding a domain that is already listed is not an error. */
export async function addOfficialDomain(domain: string, userId: string): Promise<void> {
  if (inSimulation()) {
    if (!simulated.has(domain)) simulated.set(domain, userId);
    return;
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("qr_official_domains").insert({ domain, added_by: userId });
  if (error && error.code !== "23505") fail(error);
}

/** False when nothing was deleted, which row-level security causes for other people's entries. */
export async function removeOfficialDomain(domain: string): Promise<boolean> {
  if (inSimulation()) return simulated.delete(domain);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("qr_official_domains")
    .delete()
    .eq("domain", domain)
    .select("domain");
  if (error) fail(error);
  return (data ?? []).length > 0;
}
