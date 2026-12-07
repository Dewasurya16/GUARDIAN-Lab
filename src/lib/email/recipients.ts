import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every recipient comes from here, never from a request body (spec E1); simulation mode has no real
 * mailboxes, so it yields no one.
 * Case alerts go to active admins and to the analyst whose scan triggered them, because analysts
 * only see their own cases. `ownerId` comes from the session or the scan row, never from a body.
 */
export async function caseRecipientEmails(ownerId: string | null): Promise<string[]> {
  if (!isSupabaseConfigured()) return [];
  const owner = ownerId && UUID.test(ownerId) ? ownerId : null;
  const { data, error } = await createSupabaseAdminClient()
    .from("user_profiles")
    .select("email")
    .eq("is_active", true)
    .or(owner ? `role.eq.admin,id.eq.${owner}` : "role.eq.admin");
  if (error) throw new Error(`Failed to read case recipients: ${error.message}`);
  return cleanEmails(data ?? []);
}

function cleanEmails(rows: { email: string }[]): string[] {
  const emails = rows.map((row) => row.email.trim().toLowerCase()).filter((email) => EMAIL_SHAPE.test(email));
  return Array.from(new Set(emails));
}
