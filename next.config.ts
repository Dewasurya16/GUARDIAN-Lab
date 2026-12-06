import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";

const isDev = process.env.NODE_ENV !== "production";

// Dev server reachable from the same network: allow this machine's private IPv4 addresses
// (plus DEV_ALLOWED_ORIGINS, comma-separated hosts) to load /_next dev assets and HMR.
const lanHosts = Object.values(networkInterfaces()).flat()
  .filter((n): n is NonNullable<typeof n> => !!n && n.family === "IPv4" && !n.internal)
  .map(n => n.address)
  .filter(a => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(a));
const devOrigins = [...new Set([...lanHosts, ...(process.env.DEV_ALLOWED_ORIGINS ?? "").split(",").map(s => s.trim()).filter(Boolean)])];

// Next.js dev mode (webpack HMR + eval source maps) requires 'unsafe-eval' and a
// websocket connection. Without them the browser blocks every client script,
// which silently kills hydration (theme toggle, Three.js, scroll reveal).
const scriptSrc = isDev
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'"
  : "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'";

const connectSrc = isDev
  ? "connect-src 'self' ws: wss: https://*.supabase.co wss://*.supabase.co"
  : "connect-src 'self' https://*.supabase.co wss://*.supabase.co";

const SECURITY_HEADERS = [
  ...(isDev
    ? []
    : [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]),
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-XSS-Protection",
    value: "0",
  },
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin",
  },
  {
    key: "Cross-Origin-Resource-Policy",
    value: "same-origin",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    // Camera + microphone allowed for same origin only: QR phishing live camera + Voice AI assistant.
    value: "camera=(self), microphone=(self), geolocation=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline'",
      // OpenStreetMap tiles for the Google Maps business-listing map (identity OSINT).
      "img-src 'self' data: blob: https://tile.openstreetmap.org",
      "font-src 'self' data:",
      // Voice assistant: the server TTS reply (WAV from /api/assistant/speech) is played from a blob: URL.
      "media-src 'self' blob:",
      connectSrc,
      "worker-src 'self' blob:",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

// Standalone output recreates pnpm symlinks under .next/standalone/node_modules,
// which fails with EPERM on Windows unless Developer Mode or Admin is enabled.
// Keep standalone active on Linux/Docker/macOS or when NEXT_OUTPUT_STANDALONE=true.
const enableStandaloneOutput =
  process.env.NEXT_OUTPUT_STANDALONE === "true" ||
  (process.env.NEXT_OUTPUT_STANDALONE !== "false" && process.platform !== "win32");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  ...(isDev ? { allowedDevOrigins: devOrigins } : {}),
  ...(enableStandaloneOutput ? { output: "standalone" as const } : {}),
  // Keep development's generated styles and webpack cache separate from production builds.
  distDir: process.env.NEXT_DIST_DIR || (isDev ? ".next-dev" : ".next"),
  // Keep Node-native logging, OpenTelemetry, and Redis queue drivers external from Next.js server bundles.
  serverExternalPackages: ["pino", "bullmq", "ioredis", "@opentelemetry/api"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;
