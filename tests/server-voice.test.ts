import { describe, expect, it, vi } from "vitest";
import { prefetchSpeech, speakWithServer, splitSentences, voiceConfigCache } from "@/components/assistant/server-voice";

describe("voiceConfigCache", () => {
  it("asks again after a failed lookup and remembers a real answer", async () => {
    const load = vi.fn<() => Promise<boolean | null>>().mockResolvedValueOnce(null).mockResolvedValueOnce(true);
    const config = voiceConfigCache(load);
    expect(await config.get()).toBe(false); // unknown (e.g. timeout while the route compiles): browser for now
    expect(await config.get()).toBe(true);
    expect(await config.get()).toBe(true);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it("shares one lookup between concurrent callers", async () => {
    const load = vi.fn(async () => false);
    const config = voiceConfigCache(load);
    expect(await Promise.all([config.get(), config.get()])).toEqual([false, false]);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

/** A WAV-typed reply whose bytes are the requested text, so a test can tell which sentence is playing. */
const echo = vi.fn<typeof fetch>(async (_url, init) =>
  new Response(JSON.parse(String(init!.body)).text as string, { headers: { "content-type": "audio/wav" } }));
const audio = () => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { "content-type": "audio/wav" } });
const never = () => new AbortController().signal;

describe("splitSentences", () => {
  it("splits at sentence ends, keeps a tiny opener with the next sentence, and never splits a domain", () => {
    expect(splitSentences("Baik. Saya buka Log Audit.  Ada 3 insiden baru hari ini!")).toEqual(["Baik. Saya buka Log Audit.", "Ada 3 insiden baru hari ini!"]);
    expect(splitSentences("Saya periksa contoh.com sekarang.")).toEqual(["Saya periksa contoh.com sekarang."]);
  });
  it("splits a long first sentence at a comma, so the first sound is made sooner", () => {
    expect(splitSentences("Saya isi kolom URL dengan example.com, lalu jalankan pemindaian pasifnya sekarang."))
      .toEqual(["Saya isi kolom URL dengan example.com,", "lalu jalankan pemindaian pasifnya sekarang."]);
    expect(splitSentences("Baik, saya buka Log Audit.")).toEqual(["Baik, saya buka Log Audit."]); // short: whole
    expect(splitSentences("Saya isi kolom URL dengan example.com, lalu jalankan pemindaian pasifnya sekarang. Katakan ya untuk menjalankan, atau batal. Satu lagi."))
      .toEqual(["Saya isi kolom URL dengan example.com,", "lalu jalankan pemindaian pasifnya sekarang.", "Katakan ya untuk menjalankan, atau batal. Satu lagi."]);
  });
  it("keeps at most three parts of at most 500 characters", () => {
    expect(splitSentences("Satu dua tiga. Empat lima enam. Tujuh delapan. Sembilan sepuluh.")).toEqual(["Satu dua tiga.", "Empat lima enam.", "Tujuh delapan. Sembilan sepuluh."]);
    expect(splitSentences("x".repeat(900))[0]).toHaveLength(500);
  });
});

describe("speakWithServer", () => {
  it("plays the server WAV and leaves nothing for the browser voice", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => audio());
    const play = vi.fn(async () => undefined);
    expect(await speakWithServer("Halo satu.", never(), { fetch: fetchMock, play })).toBe("");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/assistant/speech");
    expect(JSON.parse(String(init!.body))).toEqual({ text: "Halo satu." });
    expect((play.mock.calls[0] as unknown as [Blob])[0].type).toBe("audio/wav");
  });
  it("asks for the first sentence alone, then the rest while it plays, in order", async () => {
    // Aivene sometimes queues parallel TTS calls (3 at once: 2–13 s; 1 alone: 2–5 s), so the first sentence goes alone.
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const asked: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      asked.push(JSON.parse(String(init!.body)).text as string);
      if (asked.length === 1) await gate;
      return echo(url, init);
    });
    const heard: string[] = [];
    const pending = speakWithServer("Saya buka Log Audit. Ada tiga entri baru hari ini. Mau dibacakan?", never(), { fetch: fetchMock, play: async blob => { heard.push(await blob.text()); } });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(asked).toEqual(["Saya buka Log Audit."]);
    release();
    expect(await pending).toBe("");
    expect(heard).toEqual(["Saya buka Log Audit.", "Ada tiga entri baru hari ini.", "Mau dibacakan?"]);
  });
  it("does not ask for the rest when the first sentence failed", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ error: "x" }, { status: 502 }));
    expect(await speakWithServer("Gagal di awal. Sisanya tidak diminta.", never(), { fetch: fetchMock, play: async () => undefined })).toBe("Gagal di awal. Sisanya tidak diminta.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("hands the sentences the server could not say to the browser voice", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => JSON.parse(String(init!.body)).text.startsWith("Kedua")
      ? Response.json({ error: "x" }, { status: 502 }) : audio());
    const play = vi.fn(async () => undefined);
    expect(await speakWithServer("Pertama aman di sini. Kedua gagal di server.", never(), { fetch: fetchMock, play })).toBe("Kedua gagal di server.");
    expect(play).toHaveBeenCalledTimes(1);
  });
  it("hands everything to the browser voice when the server is unreachable or off", async () => {
    const play = vi.fn(async () => undefined);
    expect(await speakWithServer("Halo dua.", never(), { fetch: async () => { throw new TypeError("offline"); }, play })).toBe("Halo dua.");
    expect(await speakWithServer("Halo tiga.", never(), { fetch: async () => Response.json({ error: "off" }, { status: 503 }), play })).toBe("Halo tiga.");
    expect(play).not.toHaveBeenCalled();
  });
  it("hands everything to the browser voice when playback cannot start", async () => {
    expect(await speakWithServer("Halo empat.", never(), { fetch: async () => audio(), play: async () => { throw new DOMException("blocked", "NotAllowedError"); } })).toBe("Halo empat.");
  });
  it("stays quiet once cancelled", async () => {
    const controller = new AbortController();
    const play = vi.fn(async () => undefined);
    const pending = speakWithServer("Halo lima.", controller.signal, { fetch: () => new Promise<Response>(() => undefined), play });
    controller.abort();
    expect(await pending).toBe("");
    expect(play).not.toHaveBeenCalled();
  });
  it("fetches a repeated sentence once", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => audio());
    await speakWithServer("Katakan ya atau batal.", never(), { fetch: fetchMock, play: async () => undefined });
    await speakWithServer("Katakan ya atau batal.", never(), { fetch: fetchMock, play: async () => undefined });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("can fetch a sentence before it is needed", async () => {
    const early = vi.fn<typeof fetch>(async () => audio()), late = vi.fn<typeof fetch>(async () => audio());
    prefetchSpeech("Anda sekarang di Insiden Keamanan.", { fetch: early });
    expect(await speakWithServer("Anda sekarang di Insiden Keamanan.", never(), { fetch: late, play: async () => undefined })).toBe("");
    expect(early).toHaveBeenCalledTimes(1); expect(late).not.toHaveBeenCalled();
  });
});
