/**
 * Per-request Content-Security-Policy. Inline scripts (the theme and loader boot scripts, and the
 * React Server Components payload Next.js inlines) run only with the request's nonce, so
 * 'unsafe-inline' is no longer needed in script-src. Nothing loads WebAssembly (pdf.js gets no
 * wasmUrl and uses its JS decoders), so 'wasm-unsafe-eval' is gone too.
 */
export function buildContentSecurityPolicy({
  nonce,
  isDev,
  allowRecaptcha = false,
}: {
  nonce: string;
  isDev: boolean;
  allowRecaptcha?: boolean;
}): string {
  // webpack HMR evaluates modules with eval in development only.
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    ...(isDev ? ["'unsafe-eval'"] : []),
    ...(allowRecaptcha
      ? ["https://www.google.com/recaptcha/", "https://www.gstatic.com/recaptcha/"]
      : []),
  ].join(" ");
  const imgSrc = [
    "'self'",
    "data:",
    "blob:",
    "https://tile.openstreetmap.org",
    ...(allowRecaptcha ? ["https://www.gstatic.com/recaptcha/"] : []),
  ].join(" ");
  const connectSrc = [
    "'self'",
    ...(isDev ? ["ws:", "wss:"] : []),
    "https://*.supabase.co",
    "wss://*.supabase.co",
    ...(allowRecaptcha ? ["https://www.google.com/recaptcha/"] : []),
  ].join(" ");

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    // React style props and the loader write inline styles; style injection cannot run script.
    "style-src 'self' 'unsafe-inline'",
    // OpenStreetMap tiles for the Google Maps business-listing map (identity OSINT).
    `img-src ${imgSrc}`,
    "font-src 'self' data:",
    // Voice assistant: the server TTS reply (WAV from /api/assistant/speech) is played from a blob: URL.
    "media-src 'self' blob:",
    `connect-src ${connectSrc}`,
    ...(allowRecaptcha
      ? ["frame-src 'self' https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/"]
      : []),
    "worker-src 'self' blob:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
