import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupIdentity } from "@/lib/tools/identity-osint";
import type { IdentityToolId } from "@/features/identity-osint/tools";

// Runners stand in for the Python scanners and the network; the test is which of them a selection lets run.
const scan = (findings: object[] = []) => ({ version: "test", checked: Math.max(1, findings.length), findings: findings.length ? findings : [{ site: "GitHub", url: "https://github.com/jane", status: "Available" }] });
const tools = (...ids: IdentityToolId[]) => new Set<IdentityToolId>(ids);
const names = (report: { sources: { name: string }[] }) => report.sources.map(s => s.name);

describe("lookup stage follows the selected tools", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("runs only Sherlock when only Sherlock is selected", async () => {
    const maigret = vi.fn(async () => scan()), sherlock = vi.fn(async () => scan());
    const report = await lookupIdentity({ target: "jane", kind: "username" }, { tools: tools("sherlock"), run: maigret, runSherlock: sherlock });
    expect(maigret).not.toHaveBeenCalled();
    expect(sherlock).toHaveBeenCalledTimes(1);
    expect(names(report)).not.toContain("Maigret");
  });

  it("runs neither engine for a user-scanner-only username search and keeps the target", async () => {
    const maigret = vi.fn(async () => scan()), sherlock = vi.fn(async () => scan());
    const userScan = vi.fn(async () => ({ invalid: true }));
    const report = await lookupIdentity({ target: "jane", kind: "username" }, {
      tools: tools("user_scanner"), run: maigret, runSherlock: sherlock, userScanner: { enabled: true, run: userScan },
    });
    expect(maigret).not.toHaveBeenCalled();
    expect(sherlock).not.toHaveBeenCalled();
    expect(userScan).toHaveBeenCalledTimes(1);
    expect(report.nodes.some(n => n.id === "target")).toBe(true);
    expect(names(report).some(n => n.startsWith("user-scanner"))).toBe(true);
  });

  it("does not contact Gravatar, GitHub or DNS for an email when the contact lookup is not selected", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("{}", { status: 404 }));
    const resolveMx = vi.fn(async () => []);
    const report = await lookupIdentity({ target: "a@example.com", kind: "email" }, { tools: tools("holehe"), fetchImpl, resolveMx });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(resolveMx).not.toHaveBeenCalled();
    expect(names(report)).not.toContain("DNS MX");
  });

  it("skips the extra email's contact lookup too", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("{}", { status: 404 }));
    const resolveMx = vi.fn(async () => []);
    await lookupIdentity({ target: "jane", kind: "username", email: "a@example.com" }, { tools: tools("maigret"), run: async () => scan(), fetchImpl, resolveMx });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(resolveMx).not.toHaveBeenCalled();
  });

  it("runs holehe and ignorant independently", async () => {
    const run = vi.fn(async () => ({ invalid: true }));
    const email = await lookupIdentity({ target: "a@example.com", kind: "email" }, { tools: tools(), registrations: { enabled: true, email: false, phone: true, run } });
    expect(run).not.toHaveBeenCalled();
    expect(email.registrations).toBeUndefined();
    await lookupIdentity({ target: "+6281234567890", kind: "phone" }, { tools: tools(), registrations: { enabled: true, email: false, phone: true, run } });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("lets the server kill switch win over a selected user-scanner", async () => {
    vi.stubEnv("USER_SCANNER_ENABLED", "false");
    const userScan = vi.fn(async () => ({ invalid: true }));
    const report = await lookupIdentity({ target: "jane", kind: "username" }, {
      tools: tools("maigret", "user_scanner"), run: async () => scan(), userScanner: { enabled: true, run: userScan },
    });
    expect(userScan).not.toHaveBeenCalled();
    expect(names(report).some(n => n.startsWith("user-scanner"))).toBe(false);
  });
});
