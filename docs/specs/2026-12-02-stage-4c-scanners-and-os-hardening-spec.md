# Spec: Stage 4C — Specialized Security APIs, OS Hardening & Worker Execution

## 1. Objective
Upgrade all 4 GUARDIANS security modules from contract-only skeletons into real, deterministic, Zod-validated security scanners backed by specialized Threat Intelligence APIs (VirusTotal, MalwareBazaar/URLhaus abuse.ch, urlscan.io, OSV.dev, CISA KEV) and Pure Node.js inspectors (DNS/RDAP/SPF/DMARC, TLS/HTTP Headers, SHA-256/Entropy, CIS Benchmark Config Audit), with dual-path execution (BullMQ Worker when Redis is reachable + Direct Async Execution persisting results to Supabase `scan_jobs` & `audit_logs`).

## 2. Module Capabilities & Ground-Truth Evidence
1. **OSINT & Phishing (`osint_phishing`)**:
   - Deterministic: DNS A/AAAA/MX/TXT, RDAP registration, SPF/DKIM/DMARC, typosquatting, SSRF guard.
   - Optional API Enrichment: VirusTotal API v3 (`/domains/{d}`, `/ip_addresses/{ip}`) and URLhaus (`abuse.ch`).
2. **Malware & File Scan (`malware_scan`)**:
   - Deterministic: SHA-256 validation/hashing, file signature & static risk indicators.
   - Specialized APIs: MalwareBazaar (`mb-api.abuse.ch/api/v1/`) + VirusTotal API v3 (`/files/{sha256}`).
3. **Web Security Scan (`web_security`)**:
   - Deterministic: SSRF-guarded HTTP Security Headers audit (`HSTS`, `CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) + real `node:tls` SSL certificate inspection (issuer, expiry days, protocol, self-signed check).
   - Optional API Enrichment: urlscan.io search/result lookup.
4. **OS Hardening Audit (`os_hardening`)** *(replaces Network Anomaly as Module 4 in UI/workflows while keeping `network_anomaly` enum value for zero-downtime DB compatibility)*:
   - Deterministic CIS Benchmark Rule Engine (zero shell execution; parses Linux `sshd_config`, `sysctl.conf`, firewall status, or Windows Security Policy snapshots) producing a `0–100` compliance score and `PASS | FAIL | WARN` controls.
   - Free Real-Time Vulnerability APIs (zero API key required): OSV.dev (`api.osv.dev/v1/query`) + CISA KEV catalog cross-check for declared OS/software packages.
   - Read-only remediation checklist (HITL approval required before any human executes changes).

## 3. Security & Compatibility Invariants
- Zero shell execution from user or LLM inputs (`exec`/`spawn` strictly forbidden).
- SSRF guard blocks RFC1918/loopback/link-local/metadata endpoints on external HTTP/TLS probes.
- Graceful degradation: missing optional API keys never crash a scan; provenance lists active vs skipped sources.
- Zero-downtime DB migration `0002_add_os_hardening_module.sql` adds `'os_hardening'` to `public.security_module`.
