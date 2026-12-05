import { describe, expect, it } from "vitest";
import { classifyScriptGenerationRequest } from "@/lib/tools/os-hardening-scripts";

describe("classifyScriptGenerationRequest", () => {
  it("keeps requests that name a host or carry failed controls on the local model", () => {
    expect(classifyScriptGenerationRequest({ hostname: "srv-keuangan-01", failedControls: [] })).toBe("internal_sensitive");
    expect(classifyScriptGenerationRequest({ hostname: undefined, failedControls: [{ id: "CIS-5.2.10" }] })).toBe("internal_sensitive");
  });

  it("lets generic requests without asset details use the cloud model", () => {
    expect(classifyScriptGenerationRequest({ hostname: "   ", failedControls: [] })).toBe("public_ioc");
    expect(classifyScriptGenerationRequest({ failedControls: [] })).toBe("public_ioc");
  });
});
