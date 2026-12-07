/**
 * Per-request Content-Security-Policy. Inline scripts (the theme and loader boot scripts, and the
 * React Server Components payload Next.js inlines) run only with the request's nonce, so
 * 'unsafe-inline' is no longer needed in script-src. Nothing loads WebAssembly (pdf.js gets no
 * wasmUrl and uses its JS decoders), so 'wasm-unsafe-eval' is gone too.
 */
export function buildContentSecurityPolicy({ nonce, isDev }: { nonce: string; isDev: boolean }): string {
  // webpack HMR evaluates modules with eval in development only.
  const scriptSrc = ["'self'", `'nonce-${nonce}'`, ...(isDev ? ["'unsafe-eval'"] : [])].join(" ");
  const connectSrc = isDev
    ? "'self' ws: wss: https://*.supabase.co wss://*.supabase.co"
    : "'self' https://*.supabase.co wss://*.supabase.co";

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    // React style props and the loader write inline styles; style injection cannot run script.
    "style-src 'self' 'unsafe-inline'",
    // OpenStreetMap tiles for the Google Maps business-listing map (identity OSINT).
    "img-src 'self' data: blob: https://tile.openstreetmap.org",
    "font-src 'self' data:",
    // Voice assistant: the server TTS reply (WAV from /api/assistant/speech) is played from a blob: URL.
    "media-src 'self' blob:",
    `connect-src ${connectSrc}`,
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
