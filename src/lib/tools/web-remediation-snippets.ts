import type { WebRemediationSnippets } from "@/features/web-security/types";

export interface SnippetHeaderInput {
  header: string;
  status: "pass" | "warn" | "fail";
  present: boolean;
}

export interface SnippetGenerationInput {
  hostname?: string;
  isHttps: boolean;
  httpPort80NotEnforced?: boolean;
  headers: SnippetHeaderInput[];
  informationLeakHeaders: string[];
  tlsExpired?: boolean;
  tlsWeakProtocol?: boolean;
  tlsWeakCipher?: boolean;
  hasDeprecatedXssHeader?: boolean;
  insecureCookieCount?: number;
  corsStatus?: "pass" | "warn" | "fail";
  emailAuthMissing?: string[];
  hasHtmlMixedContent?: boolean;
  sensitiveCacheWarning?: boolean;
  missingCrossOriginIsolation?: boolean;
}

const RECOMMENDED_HEADER_VALUES: Record<string, { label: string; value: string }> = {
  "strict-transport-security": {
    label: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains; preload",
  },
  "content-security-policy": {
    label: "Content-Security-Policy",
    value:
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests",
  },
  "x-frame-options": {
    label: "X-Frame-Options",
    value: "DENY",
  },
  "x-content-type-options": {
    label: "X-Content-Type-Options",
    value: "nosniff",
  },
  "referrer-policy": {
    label: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  "permissions-policy": {
    label: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
};

function sanitizeConfigHostname(raw?: string): string {
  if (!raw) return "domain-anda.com";
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9.-]/g, "");
  return cleaned.length >= 3 ? cleaned : "domain-anda.com";
}

export function generateWebRemediationSnippets(
  input: SnippetGenerationInput,
): WebRemediationSnippets {
  const safeHost = sanitizeConfigHostname(input.hostname);
  const headersToFix = input.headers
    .filter((h) => h.status !== "pass")
    .map((h) => RECOMMENDED_HEADER_VALUES[h.header.toLowerCase()])
    .filter((entry): entry is { label: string; value: string } => Boolean(entry));

  const effectiveHeaders =
    headersToFix.length > 0
      ? headersToFix
      : Object.values(RECOMMENDED_HEADER_VALUES);

  const hasLeak = input.informationLeakHeaders.length > 0;
  const summaryNotes: string[] = [];

  if (!input.isHttps) {
    summaryNotes.push(
      "Aktifkan HTTPS dengan sertifikat TLS valid (misalnya Let's Encrypt) dan alihkan seluruh trafik HTTP (port 80) ke HTTPS (port 443).",
    );
  }
  if (input.tlsExpired) {
    summaryNotes.push(
      "Segera perbarui sertifikat SSL/TLS yang sudah kedaluwarsa dan aktifkan perpanjangan otomatis (certbot / ACME).",
    );
  }
  if (input.tlsWeakProtocol) {
    summaryNotes.push(
      "Nonaktifkan TLSv1.0/TLSv1.1 dan gunakan hanya TLSv1.2 serta TLSv1.3 (RFC 8996 / OWASP ASVS V9.1.2).",
    );
  }
  if (input.tlsWeakCipher) {
    summaryNotes.push(
      "Perkuat daftar ssl_ciphers agar hanya memakai cipher AEAD ber-Forward Secrecy (ECDHE + AES-GCM / ChaCha20-Poly1305) sesuai NIST SP 800-52.",
    );
  }
  if (input.hasDeprecatedXssHeader) {
    summaryNotes.push(
      "Atur X-XSS-Protection: 0 (atau hapus header tersebut) sesuai OWASP Secure Headers Project, lalu andalkan Content-Security-Policy ketat.",
    );
  }
  if (headersToFix.length > 0) {
    summaryNotes.push(
      `Tambahkan atau perketat ${headersToFix.length} HTTP security header (${headersToFix.map((h) => h.label).join(", ")}).`,
    );
  } else {
    summaryNotes.push(
      "Seluruh 6 security header utama sudah aktif. Contoh konfigurasi di bawah dapat dipakai sebagai baseline pengerasan standar.",
    );
  }
  if (hasLeak) {
    summaryNotes.push(
      "Sembunyikan versi server dan framework pada header Server / X-Powered-By untuk mengurangi jejak fingerprinting.",
    );
  }
  if ((input.insecureCookieCount ?? 0) > 0) {
    summaryNotes.push(
      `Tambahkan atribut Secure, HttpOnly, dan SameSite=Lax/Strict pada ${input.insecureCookieCount} cookie sesi yang belum terlindungi.`,
    );
  }
  if (input.corsStatus === "fail") {
    summaryNotes.push(
      "Hapus kombinasi Access-Control-Allow-Origin: * dengan Access-Control-Allow-Credentials: true; gunakan whitelist domain resmi.",
    );
  }
  if (input.emailAuthMissing && input.emailAuthMissing.length > 0) {
    summaryNotes.push(
      `Konfigurasikan TXT record DNS ${input.emailAuthMissing.join(" & ")} untuk mencegah pemalsuan email atas nama ${safeHost}.`,
    );
  }
  if (input.httpPort80NotEnforced) {
    summaryNotes.push(
      "Tambahkan pengalihan permanen (HTTP 301) dari port 80 (HTTP) ke HTTPS agar akses awal tidak jatuh ke plaintext.",
    );
  }
  if (input.hasHtmlMixedContent) {
    summaryNotes.push(
      "Ubah seluruh aset skrip/CSS/formulir http:// ke https:// dan aktifkan direktif CSP upgrade-insecure-requests.",
    );
  }
  if (input.sensitiveCacheWarning) {
    summaryNotes.push(
      "Tambahkan header Cache-Control: private, no-store pada halaman yang mengirim Set-Cookie agar sesi tidak tersimpan di proxy/CDN bersama.",
    );
  }
  if (input.missingCrossOriginIsolation) {
    summaryNotes.push(
      "Aktifkan Cross-Origin-Opener-Policy: same-origin dan Cross-Origin-Resource-Policy: same-origin untuk isolasi lintas-origin modern.",
    );
  }

  const extraHardeningHeaders: Array<{ label: string; value: string }> = [];
  if (input.missingCrossOriginIsolation) {
    extraHardeningHeaders.push(
      { label: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { label: "Cross-Origin-Resource-Policy", value: "same-origin" },
    );
  }

  // --- Nginx snippet ---
  const nginxLines: string[] = [];
  if (!input.isHttps || input.httpPort80NotEnforced) {
    nginxLines.push(
      "server {",
      "    listen 80;",
      `    server_name ${safeHost};`,
      "    return 301 https://$host$request_uri;",
      "}",
      "",
    );
  }
  nginxLines.push(
    "server {",
    "    listen 443 ssl http2;",
    `    server_name ${safeHost};`,
    "    ssl_protocols TLSv1.2 TLSv1.3;",
  );
  if (input.tlsWeakCipher) {
    nginxLines.push(
      '    ssl_ciphers "ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305";',
    );
  }
  nginxLines.push("    ssl_prefer_server_ciphers off;");
  if (hasLeak || headersToFix.length > 0) {
    nginxLines.push(
      "    server_tokens off;",
      "    proxy_hide_header X-Powered-By;",
    );
  }
  if ((input.insecureCookieCount ?? 0) > 0) {
    nginxLines.push("    proxy_cookie_flags ~ secure httponly samesite=lax;");
  }
  if (input.sensitiveCacheWarning) {
    nginxLines.push('    add_header Cache-Control "private, no-store" always;');
  }
  if (input.hasDeprecatedXssHeader) {
    nginxLines.push('    add_header X-XSS-Protection "0" always;');
  }
  nginxLines.push("");
  for (const h of [...effectiveHeaders, ...extraHardeningHeaders]) {
    nginxLines.push(`    add_header ${h.label} "${h.value}" always;`);
  }
  nginxLines.push("}");

  // --- Apache snippet (.htaccess / VirtualHost) ---
  const apacheLines: string[] = [];
  if (!input.isHttps || input.httpPort80NotEnforced) {
    apacheLines.push(
      "RewriteEngine On",
      "RewriteCond %{HTTPS} !=on",
      "RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]",
      "",
    );
  }
  apacheLines.push(
    "ServerTokens Prod",
    "ServerSignature Off",
    "",
    "<IfModule mod_headers.c>",
  );
  if (hasLeak) {
    apacheLines.push("    Header always unset X-Powered-By");
    apacheLines.push("    Header always unset Server");
  }
  if ((input.insecureCookieCount ?? 0) > 0) {
    apacheLines.push('    Header edit Set-Cookie ^(.*)$ "$1; HttpOnly; Secure; SameSite=Lax"');
  }
  if (input.sensitiveCacheWarning) {
    apacheLines.push('    Header always set Cache-Control "private, no-store"');
  }
  if (input.hasDeprecatedXssHeader) {
    apacheLines.push('    Header always set X-XSS-Protection "0"');
  }
  for (const h of [...effectiveHeaders, ...extraHardeningHeaders]) {
    apacheLines.push(`    Header always set ${h.label} "${h.value}"`);
  }
  apacheLines.push("</IfModule>");

  // --- Next.js snippet (next.config.ts) ---
  const nextHeadersList: Array<{ label: string; value: string }> = [
    ...effectiveHeaders,
    ...extraHardeningHeaders,
  ];
  if (input.sensitiveCacheWarning) {
    nextHeadersList.push({ label: "Cache-Control", value: "private, no-store" });
  }
  if (input.hasDeprecatedXssHeader) {
    nextHeadersList.push({ label: "X-XSS-Protection", value: "0" });
  }

  const nextHeaderEntries = nextHeadersList
    .map(
      (h) =>
        `          { key: "${h.label}", value: "${h.value.replace(/"/g, '\\"')}" },`,
    )
    .join("\n");

  const nextjsSnippet = [
    'import type { NextConfig } from "next";',
    "",
    "const nextConfig: NextConfig = {",
    "  poweredByHeader: false,",
    "  async headers() {",
    "    return [",
    "      {",
    '        source: "/(.*)",',
    "        headers: [",
    nextHeaderEntries,
    "        ],",
    "      },",
    "    ];",
    "  },",
    "};",
    "",
    "export default nextConfig;",
  ].join("\n");

  return {
    nginx: nginxLines.join("\n"),
    apache: apacheLines.join("\n"),
    nextjs: nextjsSnippet,
    summaryNotes,
  };
}
