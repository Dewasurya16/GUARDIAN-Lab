import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/0001_init_cybersec.sql",
);

describe("Supabase Migration Contract (0001_init_cybersec.sql)", () => {
  it("defines all required security tables and enables RLS on every table", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    const requiredTables = [
      "user_profiles",
      "incidents",
      "iocs",
      "scan_jobs",
      "approvals",
      "audit_logs",
    ];

    for (const table of requiredTables) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE\\s+(?:IF NOT EXISTS\\s+)?public\\.${table}\\b`, "i"));
      expect(sql).toMatch(
        new RegExp(`ALTER TABLE\\s+public\\.${table}\\s+ENABLE ROW LEVEL SECURITY`, "i"),
      );
    }
  });

  it("enforces role-based helper current_user_role() and approval status enum", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).toMatch(/CREATE TYPE\s+public\.analyst_role\s+AS ENUM\s*\(\s*'soc_analyst'\s*,\s*'admin'\s*\)/i);
    expect(sql).toMatch(/CREATE TYPE\s+public\.approval_status\s+AS ENUM\s*\(\s*'pending'\s*,\s*'approved'\s*,\s*'rejected'\s*,\s*'expired'\s*\)/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.current_user_role\(\)/i);
    expect(sql).toMatch(/SECURITY DEFINER/i);
  });

  it("restricts audit_logs writes and scan_jobs status updates to server/worker (service_role)", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    // Analysts can read audit_logs, never insert/update/delete them via authenticated client
    expect(sql).toMatch(/ON\s+public\.audit_logs\s+FOR\s+SELECT/i);
    expect(sql).not.toMatch(/ON\s+public\.audit_logs\s+FOR\s+(INSERT|UPDATE|DELETE)\s+TO\s+authenticated/i);

    // Analysts can only insert queued scan_jobs, never update/delete scan_jobs directly
    expect(sql).toMatch(/ON\s+public\.scan_jobs\s+FOR\s+INSERT/i);
    expect(sql).not.toMatch(/ON\s+public\.scan_jobs\s+FOR\s+(UPDATE|DELETE)\s+TO\s+authenticated/i);

    // Explicit privilege revocation for authenticated/anon on audit_logs & scan_jobs updates
    expect(sql).toMatch(/REVOKE\s+INSERT,\s*UPDATE,\s*DELETE\s+ON\s+public\.audit_logs\s+FROM\s+anon,\s*authenticated/i);
    expect(sql).toMatch(/REVOKE\s+UPDATE,\s*DELETE\s+ON\s+public\.scan_jobs\s+FROM\s+anon,\s*authenticated/i);
  });
});

describe("Supabase Migration Contract (0005_scan_jobs_optional_incident.sql)", () => {
  it("lets scan history rows exist without an incident and keeps them when an incident is deleted", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0005_scan_jobs_optional_incident.sql"),
      "utf8",
    );

    expect(sql).toMatch(/ALTER TABLE\s+public\.scan_jobs\s+ALTER COLUMN\s+incident_id\s+DROP NOT NULL/i);
    expect(sql).toMatch(/DROP CONSTRAINT\s+(?:IF EXISTS\s+)?scan_jobs_incident_id_fkey/i);
    expect(sql).toMatch(
      /ADD CONSTRAINT\s+scan_jobs_incident_id_fkey\s+FOREIGN KEY\s*\(incident_id\)\s+REFERENCES\s+public\.incidents\s*\(id\)\s+ON DELETE SET NULL/i,
    );
    // Schema-only change: no data rewrites in this migration.
    expect(sql).not.toMatch(/\b(UPDATE|DELETE FROM|INSERT INTO)\b/i);
  });
});

describe("Supabase Migration Contract (0006_cases_indicator.sql)", () => {
  it("adds a nullable indicator and allows only one active case per indicator", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0006_cases_indicator.sql"),
      "utf8",
    );

    expect(sql).toMatch(/ALTER TABLE\s+public\.incidents\s+ADD COLUMN\s+IF NOT EXISTS\s+indicator\s+TEXT\s*;/i);
    expect(sql).not.toMatch(/indicator\s+TEXT\s+NOT NULL/i);
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX\s+IF NOT EXISTS\s+uq_incidents_active_indicator\s+ON\s+public\.incidents\s*\(indicator\)\s+WHERE\s+indicator IS NOT NULL\s+AND\s+status IN\s*\('open',\s*'investigating'\)/i,
    );
    expect(sql).not.toMatch(/\b(UPDATE|DELETE FROM|INSERT INTO)\b/i);
  });
});

describe("Supabase Admin Guard (src/lib/db/supabase-admin.ts)", () => {
  it("refuses to run in a browser context", async () => {
    const { createSupabaseAdminClient } = await import("@/lib/db/supabase-admin");
    const originalWindow = globalThis.window;

    try {
      // Simulate accidental browser bundle execution
      Object.defineProperty(globalThis, "window", {
        value: {},
        configurable: true,
        writable: true,
      });

      expect(() => createSupabaseAdminClient()).toThrow(/browser/i);
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, "window", {
          value: originalWindow,
          configurable: true,
          writable: true,
        });
      }
    }
  });

  it("ensures no client component ever imports supabase-admin", () => {
    const srcDir = path.resolve(process.cwd(), "src");

    function walkTsFiles(dir: string): string[] {
      const results: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...walkTsFiles(full));
        } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
          results.push(full);
        }
      }
      return results;
    }

    const clientLeaks: string[] = [];
    for (const file of walkTsFiles(srcDir)) {
      const content = fs.readFileSync(file, "utf8");
      const isClientFile = /^\s*["']use client["']/.test(content);
      if (isClientFile && content.includes("supabase-admin")) {
        clientLeaks.push(file);
      }
    }

    expect(clientLeaks).toEqual([]);
  });
});
