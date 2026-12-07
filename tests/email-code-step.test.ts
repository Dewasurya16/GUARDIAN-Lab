import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmailCodeStep } from "@/app/login/email-code-step";

function render(initialCodeSent: boolean | null = true) {
  return renderToStaticMarkup(
    React.createElement(EmailCodeStep, {
      email: "sari@instansi.go.id",
      initialCodeSent,
      onVerified: async () => {},
      onBack: () => {},
    }),
  );
}

describe("EmailCodeStep", () => {
  it("uses one numeric field that phones can autofill from the email", () => {
    const html = render();
    expect(html.match(/<input/g)).toHaveLength(1);
    // React keeps camelCase in server markup, so match attribute names without regard to case.
    expect(html).toMatch(/autocomplete="one-time-code"/i);
    expect(html).toMatch(/inputmode="numeric"/i);
    expect(html).not.toMatch(/maxlength=/i);
  });

  it("labels the field and says where the code went", () => {
    const html = render();
    expect(html).toMatch(/<label[^>]*for="email-code"/);
    expect(html).toContain('id="email-code"');
    expect(html).toContain("sari@instansi.go.id");
  });

  it("names its actions concretely, all at least 44px tall", () => {
    const html = render();
    expect(html).toContain("Verifikasi dan Masuk");
    expect(html).toContain("Kirim Ulang Kode");
    expect(html).toContain("Kembali ke Masuk");
    for (const button of html.match(/<button[^>]*>/g) ?? []) expect(button).toContain("min-h-11");
  });

  it("starts with the verify button disabled until six digits are typed", () => {
    expect(render()).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });

  it("tells the reader honestly when the first code was not sent", () => {
    expect(render(false)).toContain("belum terkirim");
  });

  it("uses no em dash in its copy", () => {
    for (const state of [true, false, null] as const) expect(render(state)).not.toContain("—");
  });
});
