import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));

import { BackupCodeForm } from "@/app/login/otp/backup-code-form";
import { MfaChallengeForm } from "@/app/login/otp/mfa-challenge-form";

describe("BackupCodeForm", () => {
  const html = renderToStaticMarkup(React.createElement(BackupCodeForm, { next: "/dashboard" }));

  it("is one labelled text field that phones do not autofill or autocorrect", () => {
    expect(html.match(/<input/g)).toHaveLength(1);
    expect(html).toMatch(/<label[^>]*for="backup-code"/);
    expect(html).toMatch(/autocomplete="off"/i);
    expect(html).toMatch(/spellcheck="false"/i);
  });

  it("says what happens after a code is accepted, with a named action", () => {
    expect(html).toContain("authenticator lama dihapus");
    expect(html).toContain("Pakai Kode Cadangan</button>");
    expect(html).not.toContain("—");
  });
});

describe("MfaChallengeForm", () => {
  it("offers the backup code before email recovery", () => {
    const html = renderToStaticMarkup(React.createElement(MfaChallengeForm, { next: "/dashboard" }));
    expect(html.indexOf("Pakai kode cadangan")).toBeGreaterThan(-1);
    expect(html.indexOf("Pakai kode cadangan")).toBeLessThan(html.indexOf("Pulihkan lewat email"));
  });
});
