import { describe, expect, it } from "vitest";
import { UNKNOWN_DEVICE, clientContextFacts, readClientContext, summarizeUserAgent } from "@/lib/http/client-context";

const UA = {
  chromeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  safariMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
};

describe("summarizeUserAgent", () => {
  it.each([
    [UA.chromeWindows, "Chrome di Windows"],
    [UA.edgeWindows, "Edge di Windows"],
    [UA.safariIphone, "Safari di iOS"],
    [UA.chromeAndroid, "Chrome di Android"],
    [UA.firefoxLinux, "Firefox di Linux"],
    [UA.safariMac, "Safari di macOS"],
  ])("names %s", (ua, expected) => {
    expect(summarizeUserAgent(ua)).toBe(expected);
  });

  it("says it does not know rather than guessing", () => {
    expect(summarizeUserAgent(null)).toBe(UNKNOWN_DEVICE);
    expect(summarizeUserAgent("   ")).toBe(UNKNOWN_DEVICE);
    expect(summarizeUserAgent("curl/8.4.0")).toBe(UNKNOWN_DEVICE);
    expect(summarizeUserAgent("SomeBot (Windows NT 10.0)")).toBe("Browser lain di Windows");
  });

  it("only reads the start of an oversized header", () => {
    expect(summarizeUserAgent(`${"x".repeat(600)} Chrome/131 Windows NT`)).toBe(UNKNOWN_DEVICE);
  });
});

describe("readClientContext", () => {
  it("takes the first forwarded IP and the device name", () => {
    const request = new Request("https://guardians.example/api", {
      headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1", "user-agent": UA.chromeWindows },
    });
    expect(readClientContext(request)).toEqual({ ipAddress: "203.0.113.7", device: "Chrome di Windows" });
  });
});

describe("clientContextFacts", () => {
  it("shows the IP, or says it was not recorded", () => {
    expect(clientContextFacts({ ipAddress: null, device: "Chrome di Windows" })).toEqual([
      { label: "Alamat IP", value: "Tidak tercatat" },
      { label: "Perangkat", value: "Chrome di Windows" },
    ]);
  });
});
