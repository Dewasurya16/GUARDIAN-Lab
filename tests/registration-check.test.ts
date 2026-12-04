import { afterEach, describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";
import { lookupIdentity, markCombinedCorroboration } from "@/lib/tools/identity-osint";
import { checkRegistrations, linkPlatformsToProfiles, REGISTRATION_LIMITS, type RegistrationRunner } from "@/lib/tools/registration-check";
import { phoneMetadata } from "@/lib/tools/contact-osint";

const finding = (site: string, domain: string, status = "Registered") => ({ site, domain, method: "register", status });
const runner = (byKind: { email?: object[]; phone?: object[] }): RegistrationRunner => vi.fn(async contact => contact.kind === "email"
  ? { engine: "holehe", version: "1.61", checked: 45, findings: byKind.email ?? [] }
  : { engine: "ignorant", version: "1.2", checked: 3, findings: byKind.phone ?? [] });
const empty = (): IdentityReport => ({ kind: "email", target: "a@example.com", checkedAt: "", nodes: [{ id: "target", label: "a@example.com", kind: "target", evidence: "input", source: "Input", detail: "" }], edges: [], sources: [], notices: [], searches: [] });
const noNetwork = vi.fn(async () => new Response(null, { status: 404 })) as unknown as typeof fetch;
afterEach(() => vi.unstubAllEnvs());

describe("email/phone registration checks", () => {
  it("adds one platform node per site the email is registered on, and reports uncertain checks as limited", async () => {
    const report = empty();
    await checkRegistrations(report, "target", { kind: "email", value: "a@example.com" }, { enabled: true,
      run: runner({ email: [finding("instagram", "instagram.com"), finding("twitter", "twitter.com"), finding("spotify", "spotify.com", "NotRegistered"), finding("discord", "discord.com", "Unknown")] }) });
    expect(report.nodes.filter(n => n.kind === "platform").map(n => n.label)).toEqual(["Instagram", "X (Twitter)"]);
    expect(report.edges.filter(e => e.from === "target").every(e => e.evidence === "candidate" && e.label.includes("terdaftar"))).toBe(true);
    expect(report.sources[0]).toMatchObject({ name: "Registrasi email (holehe)", status: "limited" });
    expect(report.registrations).toMatchObject({ emails: 1, platforms: 2 });
  });

  it("joins email, phone and a username account on the same platform without treating it as corroboration", async () => {
    const run = runner({ email: [finding("instagram", "instagram.com")], phone: [finding("instagram", "instagram.com"), finding("amazon", "amazon.com")] });
    const report = await lookupIdentity({ target: "jane", kind: "username", email: "jane@example.com", phone: "081234567890" }, {
      fetchImpl: noNetwork, resolveMx: async () => [],
      run: async () => ({ version: "t", checked: 1, findings: [{ site: "Instagram", url: "https://www.instagram.com/jane/", status: "Claimed" }] }),
      runSherlock: async () => ({ version: "t", checked: 0, findings: [] }), registrations: { enabled: true, run },
    });
    linkPlatformsToProfiles(report);
    const instagram = report.nodes.find(n => n.kind === "platform" && n.label === "Instagram")!;
    const into = report.edges.filter(e => e.to === instagram.id).map(e => report.nodes.find(n => n.id === e.from)!.kind).sort();
    expect(into).toEqual(["email", "phone_info", "profile"]);
    expect(instagram.detail).toContain("jane@example.com");
    expect(instagram.detail).toContain("+6281234567890");
    expect(report.nodes.filter(n => n.kind === "platform")).toHaveLength(2);
    markCombinedCorroboration(report);
    expect(report.combined!.corroborated).toEqual([]); // a shared platform is a hint, not a link
  });

  it("maps x.com profiles to the twitter.com platform", () => {
    const report = empty();
    report.nodes.push({ id: "platform-x", label: "X (Twitter)", kind: "platform", evidence: "candidate", source: "holehe", url: "https://twitter.com/", detail: "" },
      { id: "p", label: "X", kind: "profile", evidence: "candidate", source: "Maigret", url: "https://x.com/jane", detail: "" });
    linkPlatformsToProfiles(report);
    expect(report.edges).toEqual([expect.objectContaining({ from: "p", to: "platform-x" })]);
  });

  it("respects the per-request budget, the opt-out and the server kill switch", async () => {
    const report = empty(); const run = runner({});
    for (let i = 0; i <= REGISTRATION_LIMITS.emails; i++) await checkRegistrations(report, "target", { kind: "email", value: `a${i}@example.com` }, { enabled: true, run });
    expect(run).toHaveBeenCalledTimes(REGISTRATION_LIMITS.emails);
    expect(report.registrations!.skipped).toBe(1);
    const off = vi.fn();
    await checkRegistrations(empty(), "target", { kind: "email", value: "a@example.com" }, { enabled: false, run: off });
    vi.stubEnv("IDENTITY_REGISTRATION_CHECKS", "false");
    await checkRegistrations(empty(), "target", { kind: "phone", meta: phoneMetadata("081234567890")! }, { enabled: true, run: off });
    expect(off).not.toHaveBeenCalled();
  });

  it("reports a missing installation as blocked and malformed output as unavailable", async () => {
    const report = empty();
    await checkRegistrations(report, "target", { kind: "email", value: "a@example.com" }, { enabled: true, run: async () => { throw new Error("HOLEHE_NOT_INSTALLED"); } });
    await checkRegistrations(report, "target", { kind: "phone", meta: phoneMetadata("081234567890")! }, { enabled: true, run: async () => ({ engine: "ignorant", findings: "x" }) });
    expect(report.sources.map(s => s.status)).toEqual(["blocked", "unavailable"]);
    expect(report.sources[0]!.message).toContain("requirements-maigret.txt");
  });
});
