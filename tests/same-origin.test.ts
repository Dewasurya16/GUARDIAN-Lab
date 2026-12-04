import { describe, expect, it } from "vitest";
import { isSameOrigin, requestOrigins } from "@/lib/http/same-origin";

const req = (origin: string | null, headers: Record<string, string> = {}, url = "http://0.0.0.0:3001/api/assistant") =>
  new Request(url, { method: "POST", headers: { ...(origin ? { Origin: origin } : {}), ...headers } });

describe("same-origin check", () => {
  it("accepts the address the browser used when next dev listens on 0.0.0.0", () => {
    expect(isSameOrigin(req("http://localhost:3001", { Host: "localhost:3001" }))).toBe(true);
    expect(isSameOrigin(req("http://192.168.1.39:3001", { Host: "192.168.1.39:3001" }))).toBe(true);
  });
  it("accepts an HTTPS tunnel/proxy via X-Forwarded-*", () => {
    expect(isSameOrigin(req("https://guardian.example.dev", { Host: "localhost:3001", "X-Forwarded-Host": "guardian.example.dev", "X-Forwarded-Proto": "https" }))).toBe(true);
  });
  it("rejects other sites, wrong ports and wrong schemes", () => {
    expect(isSameOrigin(req("https://evil.example", { Host: "localhost:3001" }))).toBe(false);
    expect(isSameOrigin(req("http://localhost:3000", { Host: "localhost:3001" }))).toBe(false);
    expect(isSameOrigin(req("https://localhost:3001", { Host: "localhost:3001" }))).toBe(false);
  });
  it("lets non-browser clients (no Origin) through and ignores malformed hosts", () => {
    expect(isSameOrigin(req(null))).toBe(true);
    expect(requestOrigins(req(null, { Host: "evil.example/<x>" }))).toEqual(["http://0.0.0.0:3001"]);
  });
});
