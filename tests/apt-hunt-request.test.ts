import { describe, expect, it } from "vitest";
import { huntSourcesField } from "@/features/apt-hunting/request";

describe("threat hunting request sources", () => {
  it("leaves the choice to the server while the source list is still loading", () => {
    // Sending [] here would silently skip every reputation source.
    expect(huntSourcesField(null, [])).toEqual({});
  });

  it("sends the analyst's selection once the list is shown, even when nothing is ticked", () => {
    const ready = [{ id: "threatfox", name: "ThreatFox", ready: true, note: "" }, { id: "virustotal", name: "VirusTotal", ready: true, note: "" }] as const;
    expect(huntSourcesField([...ready], ["virustotal"])).toEqual({ sources: ["virustotal"] });
    expect(huntSourcesField([...ready], [])).toEqual({ sources: [] });
  });
});
