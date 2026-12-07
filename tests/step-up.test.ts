import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { STEP_UP_REQUIRED, apiResultNeedsStepUp, responseNeedsStepUp, runWithStepUp } from "@/components/auth/step-up";
import { StepUpDialog } from "@/components/auth/step-up-dialog";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const stepUp = () => json(403, { requestId: "r", error: { code: STEP_UP_REQUIRED, message: "Masukkan kode" } });

describe("responseNeedsStepUp", () => {
  it("recognises the step-up refusal from admin and MFA routes, and leaves the body readable", async () => {
    const response = stepUp();
    expect(await responseNeedsStepUp(response)).toBe(true);
    expect((await response.json()).error.code).toBe(STEP_UP_REQUIRED);
    expect(await responseNeedsStepUp(json(403, { error: { code: "MFA_STEP_UP_REQUIRED", requestId: "r" } }))).toBe(true);
  });

  it("ignores other refusals and non-JSON bodies", async () => {
    expect(await responseNeedsStepUp(json(403, { error: { code: "ADMIN_ONLY" } }))).toBe(false);
    expect(await responseNeedsStepUp(json(400, { error: { code: STEP_UP_REQUIRED } }))).toBe(false);
    expect(await responseNeedsStepUp(new Response("nope", { status: 403 }))).toBe(false);
  });

  it("has a twin for the parsed results the login pages use", () => {
    expect(apiResultNeedsStepUp({ status: 403, body: { error: { code: STEP_UP_REQUIRED } } })).toBe(true);
    expect(apiResultNeedsStepUp({ status: 200, body: {} })).toBe(false);
  });
});

describe("runWithStepUp", () => {
  it("does not ask for a code when the server did not", async () => {
    const action = vi.fn(async () => json(200, { data: {} }));
    const requestCode = vi.fn(async () => true);
    expect((await runWithStepUp(action, responseNeedsStepUp, requestCode)).status).toBe(200);
    expect(requestCode).not.toHaveBeenCalled();
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("asks for a code, then repeats the request exactly once", async () => {
    const action = vi.fn().mockResolvedValueOnce(stepUp()).mockResolvedValueOnce(json(200, { data: {} }));
    const requestCode = vi.fn(async () => true);
    expect((await runWithStepUp(action, responseNeedsStepUp, requestCode)).status).toBe(200);
    expect(requestCode).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it("returns the original refusal when the person cancels", async () => {
    const action = vi.fn(async () => stepUp());
    const result = await runWithStepUp(action, responseNeedsStepUp, async () => false);
    expect(result.status).toBe(403);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("does not loop when the repeat is refused again", async () => {
    const action = vi.fn(async () => stepUp());
    const requestCode = vi.fn(async () => true);
    expect((await runWithStepUp(action, responseNeedsStepUp, requestCode)).status).toBe(403);
    expect(requestCode).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(2);
  });
});

describe("StepUpDialog", () => {
  const html = renderToStaticMarkup(React.createElement(StepUpDialog, { open: false, onVerified: () => {}, onCancel: () => {} }));

  it("is a labelled native dialog with one numeric code field", () => {
    expect(html).toMatch(/<dialog[^>]*aria-labelledby="step-up-title"/);
    expect(html).toContain("Konfirmasi dengan kode authenticator");
    expect(html.match(/<input/g)).toHaveLength(1);
    expect(html).toMatch(/autocomplete="one-time-code"/i);
  });

  it("offers named actions with 44px targets and no em dash", () => {
    expect(html).toContain(">Batal</button>");
    expect(html).toContain("Konfirmasi</button>");
    expect(html.match(/min-h-11/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).not.toContain("—");
  });
});
