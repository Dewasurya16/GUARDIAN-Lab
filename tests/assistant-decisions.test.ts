import { describe, expect, it, vi } from "vitest";
import { decideConfirmation, decideDictation, decideEndSession, type Decide } from "@/lib/assistant/decisions";

/** Fake decision model answering with `answer` under whatever key the code asked. */
const answering = (answer: Record<string, unknown>) => vi.fn<Decide>(async (_state, questions) => Object.fromEntries(Object.keys(questions).map(k => [k, answer])));
const failing = vi.fn<Decide>(async () => { throw new Error("down"); });
const choice = (pick: string, p: Record<string, number>) => ({ type: "choice", choice: pick, confidence: 0.9, probabilities: p });

describe("confirmation decision", () => {
  it("approves only with a clear approve", async () => {
    expect(await decideConfirmation(answering(choice("approve", { approve: 0.93, reject: 0.05, other: 0.02 })), { utterance: "gas aja", action: "Analisis" })).toBe("approve");
    expect(await decideConfirmation(answering(choice("approve", { approve: 0.7, reject: 0.2, other: 0.1 })), { utterance: "boleh deh mungkin", action: "Analisis" })).toBe("unsure");
  });
  it("maps reject and other", async () => {
    expect(await decideConfirmation(answering(choice("reject", { approve: 0.01, reject: 0.95, other: 0.04 })), { utterance: "hmm nanti dulu", action: "Analisis" })).toBe("reject");
    expect(await decideConfirmation(answering(choice("other", { approve: 0.05, reject: 0.05, other: 0.9 })), { utterance: "buka halaman insiden", action: "Analisis" })).toBe("other");
  });
  it("returns null when the model fails or answers nonsense", async () => {
    expect(await decideConfirmation(failing, { utterance: "gas", action: "Analisis" })).toBeNull();
    expect(await decideConfirmation(vi.fn<Decide>(async () => ({})), { utterance: "gas", action: "Analisis" })).toBeNull();
  });
  it("asks one choice question with the utterance as quoted data", async () => {
    const decide = answering(choice("approve", { approve: 0.9 }));
    await decideConfirmation(decide, { utterance: "gas aja", action: "Analisis Web" });
    const [state, questions] = decide.mock.calls[0]!;
    const q = Object.values(questions);
    expect(q).toHaveLength(1);
    expect(q[0]!.type).toBe("choice");
    expect(Object.keys((q[0] as { criteria: object }).criteria)).toEqual(["approve", "reject", "other"]);
    expect(state).toContain("\"gas aja\"");
    expect(state).toContain("Analisis Web");
  });
});

describe("end-session decision", () => {
  it("ends only on a confident yes", async () => {
    expect(await decideEndSession(answering({ type: "noul", noul: 0.91 }), "makasih ya, cukup sekian")).toBe(true);
    expect(await decideEndSession(answering({ type: "noul", noul: 0.5 }), "makasih")).toBe(false);
    expect(await decideEndSession(failing, "makasih")).toBe(false);
  });
});

describe("dictation decision", () => {
  it("treats the utterance as a command only when the model is fairly sure", async () => {
    expect(await decideDictation(answering(choice("command", { command: 0.85, text: 0.15 })), { utterance: "buka halaman insiden", field: "Catatan" })).toBe("command");
    expect(await decideDictation(answering(choice("command", { command: 0.6, text: 0.4 })), { utterance: "cek ulang server", field: "Catatan" })).toBe("text");
    expect(await decideDictation(failing, { utterance: "x", field: "Catatan" })).toBeNull();
  });
});
