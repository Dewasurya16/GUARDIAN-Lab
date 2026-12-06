type RawEnv = Record<string, string | undefined>;

const PLACEHOLDER_URL_MARKERS = [
  "your-project-ref.supabase.co",
  "example.supabase.co",
  "placeholder",
];

const PLACEHOLDER_KEY_MARKERS = [
  "your-supabase-anon-key",
  "your-supabase-service-role-key",
  "placeholder",
  "changeme",
];

export function isSupabaseConfigured(rawEnv: RawEnv = process.env): boolean {
  const url = rawEnv.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = rawEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey) {
    return false;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
  } catch {
    return false;
  }

  const lowerUrl = url.toLowerCase();
  const lowerKey = anonKey.toLowerCase();

  if (PLACEHOLDER_URL_MARKERS.some((marker) => lowerUrl.includes(marker))) {
    return false;
  }
  if (PLACEHOLDER_KEY_MARKERS.some((marker) => lowerKey.includes(marker))) {
    return false;
  }

  return true;
}

export function isSupabaseAdminConfigured(rawEnv: RawEnv = process.env): boolean {
  if (!isSupabaseConfigured(rawEnv)) {
    return false;
  }

  const serviceRoleKey = rawEnv.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceRoleKey) {
    return false;
  }

  const lowerServiceKey = serviceRoleKey.toLowerCase();
  if (PLACEHOLDER_KEY_MARKERS.some((marker) => lowerServiceKey.includes(marker))) {
    return false;
  }

  return true;
}

export function isSimulationModeAllowed(rawEnv: RawEnv = process.env): boolean {
  if (rawEnv.NODE_ENV === "production") {
    return false;
  }
  return !isSupabaseConfigured(rawEnv);
}
