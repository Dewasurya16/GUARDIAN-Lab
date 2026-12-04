import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IdentityGraph } from "@/app/dashboard/modules/[module]/identity-workspace";
import { identityEdgePath, layoutIdentityGraph } from "@/features/identity-osint/graph-layout";
import type { IdentityEdge, IdentityNode, IdentityReport } from "@/features/identity-osint/types";

const node = (id: string, kind: IdentityNode["kind"] = "profile"): IdentityNode => ({
  id, kind, label: id, source: "Fixture", detail: "Synthetic graph fixture", evidence: kind === "target" ? "input" : "published",
});
const edge = (from: string, to: string): IdentityEdge => ({ from, to, evidence: "published", label: "Fixture relation" });

describe("identity evidence graph", () => {
  it("lays out the entire discovery chain and shares one contact node between accounts", () => {
    const nodes = [node("target", "target"), node("first"), node("second"), node("contact", "email"), node("followup"), node("business-phone", "phone_info")];
    const edges = [edge("target", "first"), edge("target", "second"), edge("first", "contact"), edge("second", "contact"), edge("contact", "followup"), edge("followup", "business-phone")];
    const { points, width } = layoutIdentityGraph(nodes, edges);
    expect(points.size).toBe(nodes.length);
    expect([...points.values()].map(point => point.depth)).toEqual([0, 1, 1, 2, 3, 4]);
    expect(points.get("contact")!.x).toBeGreaterThan(points.get("first")!.x);
    expect(points.get("business-phone")!.x).toBeLessThan(width - 100);
    expect(new Set([...points.values()].map(point => `${point.x}:${point.y}`)).size).toBe(nodes.length);
  });
  it("terminates on cycles, preserves disconnected nodes and ignores dangling edges", () => {
    const nodes = [node("root", "target"), node("a"), node("b"), node("orphan")];
    const graph = layoutIdentityGraph(nodes, [edge("root", "a"), edge("a", "b"), edge("b", "root"), edge("missing", "b")]);
    expect(graph.rootId).toBe("root");
    expect(graph.points.size).toBe(4);
    expect(graph.points.get("orphan")!.depth).toBe(2);
    const a = graph.points.get("a")!, b = graph.points.get("b")!;
    expect(identityEdgePath(a, b)).toContain(`M ${a.x + 22}`);
    expect(identityEdgePath(a, a)).not.toContain("NaN");
  });
  it("handles empty graphs and chooses the target regardless of array order", () => {
    const empty = layoutIdentityGraph([], []);
    expect(empty.points.size).toBe(0);
    expect(empty.width).toBeGreaterThan(0);
    const graph = layoutIdentityGraph([node("profile"), node("input", "target")], [edge("input", "profile")]);
    expect(graph.rootId).toBe("input");
    expect(graph.points.get("input")!.depth).toBe(0);
    expect(graph.points.get("profile")!.depth).toBe(1);
  });
  it("renders deep nodes, source evidence and an empty report without losing observations", () => {
    const report: IdentityReport = {
      kind: "username", target: "Synthetic target", checkedAt: "2026-12-03T00:00:00Z",
      nodes: [node("target", "target"), node("account"), node("email-contact", "email"), node("linked-account")],
      edges: [
        {...edge("target", "account"), evidence:"candidate", sourceUrl:"https://example.org/account", checkedAt:"2026-12-03T00:00:00Z"},
        {...edge("target", "email-contact"), evidence:"input", label:"Dicari bersama"},
        edge("account", "email-contact"), edge("email-contact", "linked-account"),
      ], sources: [], searches: [], notices: [],
    };
    const html = renderToStaticMarkup(React.createElement(IdentityGraph, {report}));
    expect(html).toContain("linked-account");
    expect(html).toContain("email-contact");
    expect(html).toContain('href="https://example.org/account"');
    expect(html).toContain("Petunjuk / kandidat");
    expect(html).toContain('stroke-dasharray="6 5"');
    expect(html).toContain('stroke-dasharray="2 6"');
    expect(html).toContain("Dipublikasikan sumber");
    expect(renderToStaticMarkup(React.createElement(IdentityGraph, {report:{...report,nodes:[],edges:[]}}))).toContain("Belum ada node");
  });
});
