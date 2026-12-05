import type {
  BrowserIsolationAndCacheAudit,
  CookiePrefixScopeFinding,
  CookieSecurityCheck,
  CorsConfigurationAudit,
  CspDirectiveAudit,
  DeprecatedHeaderFinding,
  DetailedWebFinding,
  DnsCaaAudit,
  EmailAuthPosture,
  HtmlSecurityAudit,
  HttpToHttpsRedirectCheck,
  OwaspCompliancePillar,
  OwaspComplianceSummary,
  TlsCipherAudit,
} from "@/features/web-security/types";

export type { CookiePrefixScopeFinding };

export interface WebFindingStandardRef {
  owaspTop10: string;
  owaspAsvs: string;
  cweId?: string;
  wstgId: string;
}

const FINDING_STANDARD_MAP: Record<string, WebFindingStandardRef> = {
  "tls-no-https": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.1.1",
    cweId: "CWE-319",
    wstgId: "WSTG-CRYP-03",
  },
  "tls-expired": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.2.1",
    cweId: "CWE-298",
    wstgId: "WSTG-CRYP-01",
  },
  "tls-untrusted": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.2.1",
    cweId: "CWE-295",
    wstgId: "WSTG-CRYP-01",
  },
  "tls-expiring-soon": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.2.1",
    cweId: "CWE-298",
    wstgId: "WSTG-CRYP-01",
  },
  "tls-legacy-protocol": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.1.2",
    cweId: "CWE-326",
    wstgId: "WSTG-CRYP-01",
  },
  "tls-weak-cipher": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.1.2",
    cweId: "CWE-327",
    wstgId: "WSTG-CRYP-01",
  },
  "tls-inspection-error": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.2.1",
    cweId: "CWE-295",
    wstgId: "WSTG-CRYP-01",
  },
  "tls-http-port80-no-redirect": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.1.1",
    cweId: "CWE-319",
    wstgId: "WSTG-CRYP-03",
  },
  "header-strict-transport-security": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V14.4.5",
    cweId: "CWE-523",
    wstgId: "WSTG-CONF-07",
  },
  "header-content-security-policy": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.4.3",
    cweId: "CWE-693",
    wstgId: "WSTG-CONF-12",
  },
  "header-csp-directives": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.4.3",
    cweId: "CWE-693",
    wstgId: "WSTG-CONF-12",
  },
  "header-x-frame-options": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.4.7",
    cweId: "CWE-1021",
    wstgId: "WSTG-CLNT-09",
  },
  "header-x-content-type-options": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.4.4",
    cweId: "CWE-693",
    wstgId: "WSTG-CONF-07",
  },
  "header-referrer-policy": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.4.6",
    cweId: "CWE-200",
    wstgId: "WSTG-CONF-07",
  },
  "header-permissions-policy": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.4.1",
    cweId: "CWE-693",
    wstgId: "WSTG-CONF-07",
  },
  "header-deprecated-security": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.4.1",
    cweId: "CWE-693",
    wstgId: "WSTG-CONF-07",
  },
  "headers-cross-origin-isolation": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.4.1",
    cweId: "CWE-693",
    wstgId: "WSTG-CONF-07",
  },
  "html-mixed-content": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.1.1",
    cweId: "CWE-319",
    wstgId: "WSTG-CRYP-03",
  },
  "html-insecure-form": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.1.1",
    cweId: "CWE-319",
    wstgId: "WSTG-CRYP-03",
  },
  "html-missing-sri": {
    owaspTop10: "A08:2021 Software and Data Integrity Failures",
    owaspAsvs: "ASVS V14.2.3",
    cweId: "CWE-353",
    wstgId: "WSTG-CLNT-01",
  },
  "html-reverse-tabnabbing": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.4.7",
    cweId: "CWE-1022",
    wstgId: "WSTG-CLNT-09",
  },
  "html-meta-generator": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.3.3",
    cweId: "CWE-200",
    wstgId: "WSTG-INFO-08",
  },
  "cookie-security-flags": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V3.4.1",
    cweId: "CWE-614",
    wstgId: "WSTG-SESS-02",
  },
  "cookie-prefix-scope": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V3.4.4",
    cweId: "CWE-1275",
    wstgId: "WSTG-SESS-02",
  },
  "cors-wildcard-credentials": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.5.3",
    cweId: "CWE-942",
    wstgId: "WSTG-CLNT-07",
  },
  "cors-reflected-origin-credentials": {
    owaspTop10: "A01:2021 Broken Access Control",
    owaspAsvs: "ASVS V14.5.3",
    cweId: "CWE-942",
    wstgId: "WSTG-CLNT-07",
  },
  "cors-null-origin": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.5.3",
    cweId: "CWE-942",
    wstgId: "WSTG-CLNT-07",
  },
  "cors-wildcard-origin": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.5.3",
    cweId: "CWE-942",
    wstgId: "WSTG-CLNT-07",
  },
  "cors-missing-vary-origin": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.5.3",
    cweId: "CWE-525",
    wstgId: "WSTG-CLNT-07",
  },
  "cache-sensitive-cookie-response": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V8.2.1",
    cweId: "CWE-525",
    wstgId: "WSTG-ATHN-06",
  },
  "dns-caa-missing": {
    owaspTop10: "A02:2021 Cryptographic Failures",
    owaspAsvs: "ASVS V9.2.1",
    cweId: "CWE-295",
    wstgId: "WSTG-CRYP-01",
  },
  "email-auth-spf-permissive": {
    owaspTop10: "A08:2021 Software and Data Integrity Failures",
    owaspAsvs: "RFC 7208 (SPF)",
    cweId: "CWE-290",
    wstgId: "WSTG-INFO-02",
  },
  "email-auth-spf-missing": {
    owaspTop10: "A08:2021 Software and Data Integrity Failures",
    owaspAsvs: "RFC 7208 (SPF)",
    cweId: "CWE-290",
    wstgId: "WSTG-INFO-02",
  },
  "email-auth-dmarc-missing": {
    owaspTop10: "A08:2021 Software and Data Integrity Failures",
    owaspAsvs: "RFC 7489 (DMARC)",
    cweId: "CWE-290",
    wstgId: "WSTG-INFO-02",
  },
  "email-auth-dmarc-none": {
    owaspTop10: "A08:2021 Software and Data Integrity Failures",
    owaspAsvs: "RFC 7489 (DMARC)",
    cweId: "CWE-290",
    wstgId: "WSTG-INFO-02",
  },
  "exposure-server-fingerprint": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.3.3",
    cweId: "CWE-200",
    wstgId: "WSTG-INFO-02",
  },
  "exposure-robots-txt": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "ASVS V14.3.3",
    cweId: "CWE-200",
    wstgId: "WSTG-INFO-03",
  },
  "exposure-security-txt-missing": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "RFC 9116",
    cweId: "CWE-1059",
    wstgId: "WSTG-INFO-03",
  },
  "exposure-security-txt-found": {
    owaspTop10: "A05:2021 Security Misconfiguration",
    owaspAsvs: "RFC 9116",
    wstgId: "WSTG-INFO-03",
  },
};

export function getFindingStandardReference(
  findingId: string,
): WebFindingStandardRef {
  if (findingId.startsWith("header-deprecated-")) {
    return (
      FINDING_STANDARD_MAP["header-deprecated-security"] ?? {
        owaspTop10: "A05:2021 Security Misconfiguration",
        owaspAsvs: "ASVS V14.4.1",
        cweId: "CWE-693",
        wstgId: "WSTG-CONF-07",
      }
    );
  }
  return (
    FINDING_STANDARD_MAP[findingId] ?? {
      owaspTop10: "A05:2021 Security Misconfiguration",
      owaspAsvs: "ASVS V14.1.1",
      cweId: "CWE-16",
      wstgId: "WSTG-CONF-07",
    }
  );
}

export function enrichFindingWithStandards(
  finding: DetailedWebFinding,
): DetailedWebFinding {
  const ref = getFindingStandardReference(finding.id);
  return {
    ...finding,
    owaspTop10: finding.owaspTop10 ?? ref.owaspTop10,
    owaspAsvs: finding.owaspAsvs ?? ref.owaspAsvs,
    cweId: finding.cweId ?? ref.cweId,
    wstgId: finding.wstgId ?? ref.wstgId,
  };
}

/**
 * Evaluates TLS protocol and cipher suite against NIST SP 800-52 Rev. 2 and OWASP ASVS V9.1.2.
 */
export function evaluateTlsCipherStrength(
  protocol: string | null | undefined,
  cipherName: string | null | undefined,
): TlsCipherAudit {
  if (!protocol && !cipherName) {
    return {
      strength: "unknown",
      hasForwardSecrecy: false,
      isAead: false,
      warnings: [],
      note: "Cipher suite TLS tidak tersedia untuk dievaluasi.",
    };
  }

  const upperProto = (protocol ?? "").toUpperCase();
  const upperCipher = (cipherName ?? "").toUpperCase();

  if (upperProto === "TLSV1" || upperProto === "TLSV1.1" || upperProto === "SSLV3") {
    return {
      strength: "weak",
      hasForwardSecrecy: false,
      isAead: false,
      warnings: [`Protokol usang ${protocol} tidak memenuhi RFC 8996 dan NIST SP 800-52.`],
      note: `Protokol ${protocol} sudah tidak aman dan wajib dinonaktifkan.`,
    };
  }

  if (upperProto === "TLSV1.3") {
    if (upperCipher.includes("CCM_8")) {
      return {
        strength: "weak",
        hasForwardSecrecy: true,
        isAead: true,
        warnings: [
          "Cipher TLSv1.3 dengan tag autentikasi 64-bit terpotong (CCM_8) tidak memenuhi standar NIST SP 800-52 Rev. 2.",
        ],
        note: `Cipher suite ${cipherName} memakai tag autentikasi pendek (CCM_8); gunakan AES-GCM atau ChaCha20-Poly1305.`,
      };
    }
    return {
      strength: "strong",
      hasForwardSecrecy: true,
      isAead: true,
      warnings: [],
      note: `TLSv1.3 (${cipherName ?? "AEAD"}) menyediakan Forward Secrecy dan enkripsi AEAD modern.`,
    };
  }

  if (!upperCipher) {
    return {
      strength: "unknown",
      hasForwardSecrecy: false,
      isAead: false,
      warnings: [],
      note: "Negosiasi TLS berhasil namun detail cipher suite tidak dilaporkan.",
    };
  }

  const warnings: string[] = [];
  if (/(?:RC4|3DES|DES|NULL|EXPORT|MD5|ADH|AECDH|IDEA|SEED)/.test(upperCipher)) {
    warnings.push("Menggunakan algoritma kriptografi lemah atau usang (RC4/3DES/DES/NULL/MD5).");
  }

  const hasForwardSecrecy = /(?:ECDHE|DHE)/.test(upperCipher);
  if (!hasForwardSecrecy) {
    warnings.push("Tidak menggunakan Perfect Forward Secrecy (ECDHE/DHE) pada TLS 1.2.");
  }

  const isAead = /(?:GCM|CHACHA20|POLY1305|CCM)/.test(upperCipher);
  if (!isAead) {
    warnings.push("Tidak menggunakan mode enkripsi AEAD (GCM/ChaCha20-Poly1305); rentan serangan padding CBC.");
  }

  if (warnings.length > 0) {
    return {
      strength: "weak",
      hasForwardSecrecy,
      isAead,
      warnings,
      note: `Cipher suite ${cipherName} tidak memenuhi standar NIST SP 800-52 Rev. 2 / OWASP ASVS V9.1.2.`,
    };
  }

  return {
    strength: "strong",
    hasForwardSecrecy: true,
    isAead: true,
    warnings: [],
    note: `Cipher suite ${cipherName} kuat (mendukung Forward Secrecy dan enkripsi AEAD).`,
  };
}

const OVERLY_BROAD_CSP_TOKENS = new Set([
  "*",
  "http:",
  "https:",
  "data:",
  "blob:",
  "filesystem:",
]);

/**
 * Parses a Content-Security-Policy header into a directive -> tokens map (W3C CSP first-directive-wins).
 */
export function parseCspDirectives(cspValue: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const rawPart of cspValue.split(";")) {
    const trimmed = rawPart.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    const name = tokens[0]?.toLowerCase();
    if (!name || directives.has(name)) continue;
    directives.set(
      name,
      tokens.slice(1).map((token) => token.toLowerCase()),
    );
  }
  return directives;
}

/**
 * Returns true only when CSP frame-ancestors is present and strictly restricts embedding (no '*', http:, https:, or plaintext http://).
 */
export function isCspFrameAncestorsStrict(cspValue: string | null): boolean {
  if (!cspValue || !cspValue.trim()) return false;
  const directives = parseCspDirectives(cspValue);
  const tokens = directives.get("frame-ancestors");
  if (!tokens || tokens.length === 0) return false;
  if (tokens.length === 1 && tokens[0] === "'none'") return true;

  return tokens.every((token) => {
    if (token === "'self'") return true;
    if (OVERLY_BROAD_CSP_TOKENS.has(token) || token.startsWith("http://")) {
      return false;
    }
    return /^https:\/\/[^\s*]+$/.test(token);
  });
}

function hasOverlyBroadDirectiveToken(tokens: string[]): boolean {
  return tokens.some(
    (token) => OVERLY_BROAD_CSP_TOKENS.has(token) || token.startsWith("http://"),
  );
}

/**
 * Checks OWASP CSP Cheat Sheet & ASVS V14.4.3 defensive directives when CSP is present.
 */
export function evaluateCspDirectives(cspValue: string | null): CspDirectiveAudit {
  if (!cspValue || !cspValue.trim()) {
    return {
      present: false,
      missingHardeningDirectives: [],
      note: "Header Content-Security-Policy belum terpasang.",
    };
  }

  const directives = parseCspDirectives(cspValue);
  const defaultTokens = directives.get("default-src") ?? [];
  const hasStrictDefaultNone =
    defaultTokens.length === 1 && defaultTokens[0] === "'none'";
  const missing: string[] = [];

  const objectTokens = directives.get("object-src");
  const objectSrcStrict = objectTokens
    ? objectTokens.length === 1 && objectTokens[0] === "'none'"
    : hasStrictDefaultNone;
  if (!objectSrcStrict) {
    missing.push("object-src 'none'");
  }

  const baseUriTokens = directives.get("base-uri");
  if (
    !baseUriTokens ||
    baseUriTokens.length === 0 ||
    hasOverlyBroadDirectiveToken(baseUriTokens)
  ) {
    missing.push("base-uri 'self'");
  }

  if (!isCspFrameAncestorsStrict(cspValue)) {
    missing.push("frame-ancestors 'none'");
  }

  const formActionTokens = directives.get("form-action");
  if (
    !formActionTokens ||
    formActionTokens.length === 0 ||
    hasOverlyBroadDirectiveToken(formActionTokens)
  ) {
    missing.push("form-action 'self'");
  }

  if (missing.length === 0) {
    return {
      present: true,
      missingHardeningDirectives: [],
      note: "Direktif pengerasan CSP inti (object-src, base-uri, frame-ancestors, form-action) lengkap sesuai OWASP ASVS V14.4.3.",
    };
  }

  return {
    present: true,
    missingHardeningDirectives: missing,
    note: `CSP aktif, namun disarankan menambahkan atau memperketat direktif pengerasan OWASP: ${missing.join(", ")}.`,
  };
}

/**
 * Detects deprecated or harmful legacy security headers per OWASP Secure Headers Project (OSHP).
 */
export function evaluateDeprecatedHeaders(
  responseHeaders: Map<string, string>,
): DeprecatedHeaderFinding[] {
  const issues: DeprecatedHeaderFinding[] = [];

  const xssProtection = responseHeaders.get("x-xss-protection");
  if (xssProtection && /^\s*1\b/.test(xssProtection)) {
    issues.push({
      header: "x-xss-protection",
      value: xssProtection,
      reason:
        "OWASP Secure Headers Project tidak lagi menyarankan X-XSS-Protection: 1 karena dapat memicu celah XS-Leaks pada browser lama.",
      recommendation:
        "Atur X-XSS-Protection: 0 atau hapus header ini, lalu andalkan Content-Security-Policy yang ketat.",
    });
  }

  const hpkp =
    responseHeaders.get("public-key-pins") ??
    responseHeaders.get("public-key-pins-report-only");
  if (hpkp) {
    issues.push({
      header: responseHeaders.has("public-key-pins")
        ? "public-key-pins"
        : "public-key-pins-report-only",
      value: hpkp,
      reason:
        "Header Public-Key-Pins (HPKP) sudah usang dan berisiko memutus akses domain permanen saat rotasi sertifikat.",
      recommendation:
        "Hapus header Public-Key-Pins dan gunakan catatan DNS CAA (RFC 8659).",
    });
  }

  const expectCt = responseHeaders.get("expect-ct");
  if (expectCt) {
    issues.push({
      header: "expect-ct",
      value: expectCt,
      reason:
        "Header Expect-CT sudah dideprekasi karena Certificate Transparency kini ditegakkan otomatis oleh browser modern.",
      recommendation: "Hapus header Expect-CT untuk menjaga respons HTTP tetap bersih.",
    });
  }

  return issues;
}

const SESSION_COOKIE_NAME_RE =
  /(?:sess|sid|token|auth|jwt|csrf|xsrf|login|account|id_token)/i;

const CLIENT_READABLE_COOKIE_NAME_RE =
  /^(?:(?:__host-|__secure-)?(?:xsrf|csrf)[_-]?token|theme|locale|lang|language|timezone|tz|consent|cookie[_-]?consent|_ga|_gid|_gat)$/i;

export function isLikelySessionCookieName(cookieName: string): boolean {
  return SESSION_COOKIE_NAME_RE.test(cookieName);
}

export function isExpectedClientReadableCookie(cookieName: string): boolean {
  return CLIENT_READABLE_COOKIE_NAME_RE.test(cookieName.trim());
}

/**
 * Evaluates OWASP ASVS V3.4.4 / V3.4.5 cookie prefix (__Host- / __Secure-) and broad Domain scope.
 */
export function evaluateCookiePrefixScope(
  rawSetCookies: string[],
): CookiePrefixScopeFinding[] {
  const results: CookiePrefixScopeFinding[] = [];

  for (const raw of rawSetCookies.slice(0, 12)) {
    const segments = raw
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    const name = segments[0]?.split("=")[0]?.trim() || "";
    if (!name || !SESSION_COOKIE_NAME_RE.test(name)) continue;

    const attrs = segments.slice(1);
    const domainAttr = attrs.find((a) => /^domain\s*=/i.test(a));
    const issues: string[] = [];

    if (!name.startsWith("__Host-") && !name.startsWith("__Secure-")) {
      issues.push(
        "Cookie sensitif belum memakai prefix __Host- atau __Secure- (OWASP ASVS V3.4.4).",
      );
    }
    if (domainAttr) {
      issues.push(
        `Cookie menetapkan atribut ${domainAttr} sehingga dapat dibaca lintas subdomain (OWASP ASVS V3.4.5).`,
      );
    }

    if (issues.length > 0) {
      results.push({ cookieName: name, issues });
    }
  }

  return results;
}

export function buildOwaspComplianceSummary(params: {
  isHttps: boolean;
  tlsExpired: boolean;
  tlsAuthorized?: boolean;
  tlsError?: string;
  tlsProtocol: string | null;
  tlsCipherAudit: TlsCipherAudit;
  httpToHttpsCheck: HttpToHttpsRedirectCheck;
  headers: Array<{ header: string; status: "pass" | "warn" | "fail" }>;
  cspDirectiveAudit: CspDirectiveAudit;
  deprecatedHeaders: DeprecatedHeaderFinding[];
  corsAudit: CorsConfigurationAudit;
  browserIsolation: BrowserIsolationAndCacheAudit;
  cookieAudit: CookieSecurityCheck[];
  cookiePrefixFindings?: CookiePrefixScopeFinding[];
  htmlAudit: HtmlSecurityAudit;
  emailAuthPosture: EmailAuthPosture;
  caaAudit: DnsCaaAudit;
  informationLeakHeaders: string[];
}): OwaspComplianceSummary {
  const toStatus = (percent: number): "pass" | "warn" | "fail" =>
    percent >= 80 ? "pass" : percent >= 50 ? "warn" : "fail";

  // 1. OWASP A02:2021 Cryptographic Failures (TLS, Cipher, HTTPS Redirect, HSTS, CAA)
  const hstsPass = params.headers.some(
    (h) => h.header === "strict-transport-security" && h.status === "pass",
  );
  const a02Checks = [
    params.isHttps,
    params.isHttps && !params.tlsExpired && params.tlsAuthorized !== false && !params.tlsError,
    params.tlsProtocol !== "TLSv1" && params.tlsProtocol !== "TLSv1.1" && params.isHttps,
    params.tlsCipherAudit.strength !== "weak" && params.isHttps,
    params.httpToHttpsCheck.status === "enforced" ||
      params.httpToHttpsCheck.status === "unreachable" ||
      !params.httpToHttpsCheck.checked,
    hstsPass,
    !params.caaAudit.domainChecked || params.caaAudit.present,
  ];
  const a02Passed = a02Checks.filter(Boolean).length;
  const a02Percent = Math.round((a02Passed / a02Checks.length) * 100);

  // 2. OWASP A05:2021 Security Misconfiguration (Headers, CSP depth, CORS, Isolation, Deprecated, Leak)
  const coreHeaderPassCount = params.headers.filter((h) => h.status === "pass").length;
  const a05Checks = [
    coreHeaderPassCount >= 5,
    params.cspDirectiveAudit.present &&
      params.cspDirectiveAudit.missingHardeningDirectives.length <= 1,
    params.corsAudit.status === "pass",
    params.deprecatedHeaders.length === 0,
    params.informationLeakHeaders.length === 0,
    Boolean(params.browserIsolation.coop || params.browserIsolation.corp),
  ];
  const a05Passed = a05Checks.filter(Boolean).length;
  const a05Percent = Math.round((a05Passed / a05Checks.length) * 100);

  // 3. OWASP A08:2021 Software & Data Integrity (SRI, Mixed Content, Form HTTPS, Tabnabbing, SPF/DMARC)
  const a08Checks = [
    params.htmlAudit.mixedContentUrls.length === 0,
    params.htmlAudit.insecureFormActions.length === 0,
    params.htmlAudit.externalScriptsWithoutSri.length === 0,
    (params.htmlAudit.unsafeBlankLinks ?? []).length === 0,
    !params.emailAuthPosture.domainChecked || params.emailAuthPosture.spf.status === "pass",
    !params.emailAuthPosture.domainChecked || params.emailAuthPosture.dmarc.status === "pass",
  ];
  const a08Passed = a08Checks.filter(Boolean).length;
  const a08Percent = Math.round((a08Passed / a08Checks.length) * 100);

  // 4. OWASP ASVS V3 Session & Cookie Protection
  const hasCookiesObserved = params.cookieAudit.length > 0;
  const cookiesAllSecure = params.cookieAudit.every((c) => c.status === "pass");
  const cookiePrefixClean = (params.cookiePrefixFindings ?? []).length === 0;
  const asvsV3Checks = hasCookiesObserved
    ? [
        cookiesAllSecure,
        cookiePrefixClean,
        !params.browserIsolation.sensitiveCacheWarning,
      ]
    : [!params.browserIsolation.sensitiveCacheWarning];
  const asvsV3Passed = asvsV3Checks.filter(Boolean).length;
  const asvsV3Percent = Math.round((asvsV3Passed / asvsV3Checks.length) * 100);

  // 5. OWASP A10:2021 SSRF Protection & Safe Passive Boundary (Always enforced by GUARDIANS engine)
  const a10Checks = [true, true];
  const a10Passed = 2;
  const a10Percent = 100;

  const pillars: OwaspCompliancePillar[] = [
    {
      id: "a02_crypto",
      code: "OWASP A02:2021",
      title: "Cryptographic Failures",
      standardRef: "ASVS V9 | NIST SP 800-52 | RFC 8996",
      passed: a02Passed,
      total: a02Checks.length,
      percent: a02Percent,
      status: toStatus(a02Percent),
      summary: "HTTPS, validitas sertifikat CA, TLS 1.2/1.3, cipher AEAD/PFS, HSTS, dan DNS CAA.",
    },
    {
      id: "a05_misconfig",
      code: "OWASP A05:2021",
      title: "Security Misconfiguration",
      standardRef: "ASVS V14 | OWASP OSHP | WSTG-CONF",
      passed: a05Passed,
      total: a05Checks.length,
      percent: a05Percent,
      status: toStatus(a05Percent),
      summary: "6 Security Headers, direktif CSP, CORS, header usang, COOP/CORP, dan kebocoran server.",
    },
    {
      id: "a08_integrity",
      code: "OWASP A08:2021",
      title: "Software & Data Integrity",
      standardRef: "ASVS V14.2 | WSTG-CLNT | RFC 7489",
      passed: a08Passed,
      total: a08Checks.length,
      percent: a08Percent,
      status: toStatus(a08Percent),
      summary: "Subresource Integrity (SRI), Mixed Content, form HTTPS, tabnabbing, SPF, dan DMARC.",
    },
    {
      id: "asvs_v3_session",
      code: "OWASP ASVS V3",
      title: "Session & Cookie Security",
      standardRef: "WSTG-SESS-02 | ASVS V3.4 & V8.2",
      passed: asvsV3Passed,
      total: asvsV3Checks.length,
      percent: asvsV3Percent,
      status: toStatus(asvsV3Percent),
      summary: hasCookiesObserved
        ? "Flag Secure, HttpOnly, SameSite, prefix __Host-/__Secure- & scope cookie sesi, serta Cache-Control."
        : "Respons tidak menetapkan cookie sesi; kontrol flag cookie tidak dapat diobservasi secara pasif, Cache-Control diperiksa.",
    },
    {
      id: "a10_ssrf_guard",
      code: "OWASP A10:2021",
      title: "SSRF Guard & Passive Boundary",
      standardRef: "WSTG-INPV-19 | Non-Exploitative",
      passed: a10Passed,
      total: a10Checks.length,
      percent: a10Percent,
      status: "pass",
      summary: "Blokir otomatis IP privat/metadata/port internal dan pemindaian pasif non-destruktif.",
    },
  ];

  // Avoid inflating overall compliance when no session cookies were observed on the response.
  const scoredTargetPillars = hasCookiesObserved
    ? pillars.slice(0, 4)
    : pillars.slice(0, 3);
  const overallPercent = Math.round(
    scoredTargetPillars.reduce((sum, p) => sum + p.percent, 0) /
      scoredTargetPillars.length,
  );

  return {
    overallPercent,
    pillars,
    standardsReferenced: [
      "OWASP Top 10:2021",
      "OWASP ASVS v4.0.3",
      "OWASP WSTG v4.2",
      "OWASP Secure Headers Project",
      "NIST SP 800-52 Rev. 2",
      "CWE",
      "RFC 8996 / 9116 / 8659 / 7489",
    ],
    passiveScopeCovered: [
      "A02:2021 Cryptographic Failures (TLS, cipher, redirect HTTPS, HSTS, CAA)",
      "A05:2021 Security Misconfiguration (HTTP headers, CSP, CORS, isolasi browser, server leak)",
      "A08:2021 Software & Data Integrity (SRI, Mixed Content, form HTTPS, SPF/DMARC)",
      "ASVS V3 Session & Cookie Flags (Secure, HttpOnly, SameSite, Cache-Control)",
      "A10:2021 SSRF Protection pada jalur redirect & batas scan pasif",
    ],
    passiveScopeOutOfScope: [
      "A01:2021 Broken Access Control (IDOR, privilege escalation, bypass otorisasi)",
      "A03:2021 Injection (SQL Injection, NoSQLi, Command Injection, Active XSS)",
      "A04:2021 Insecure Design & celah logika bisnis aplikasi",
      "A07:2021 Identification & Authentication Failures (brute-force, bypass MFA)",
    ],
    scopeDisclaimer:
      "Pemindaian pasif ini mengaudit postur perimeter, enkripsi, dan konfigurasi HTTP tanpa mengirim payload serangan. Nilai Grade A tidak menggantikan uji penetrasi aktif berizin (active pentest / HITL) untuk celah injeksi maupun otorisasi sisi server.",
  };
}
