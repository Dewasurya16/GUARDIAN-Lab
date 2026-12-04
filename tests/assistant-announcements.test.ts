import { describe, expect, it } from "vitest";
import { createAnnouncementQueue } from "@/components/assistant/announcements";

// Voice regression: "Proses selesai" was spoken the moment a scan finished, cutting off the reply to the
// next command, and turned the mic back on before the requested page had loaded. Announcements now wait
// in a queue that the assistant reads only when it is about to listen again.
describe("voice announcement queue", () => {
  it("holds announcements until the assistant asks, oldest first", () => {
    const queue = createAnnouncementQueue();
    queue.add({ message: "Proses selesai.", session: 1 });
    queue.add({ message: "Pencarian identitas selesai." });
    expect(queue.next(1)).toBe("Proses selesai.");
    expect(queue.next(1)).toBe("Pencarian identitas selesai.");
    expect(queue.next(1)).toBeNull();
  });

  it("drops an announcement about a page whose voice session has ended", () => {
    const queue = createAnnouncementQueue();
    queue.add({ message: "Proses selesai. Ucapkan bacakan hasil untuk ringkasannya.", session: 1 });
    expect(queue.next(2)).toBeNull();
  });

  it("keeps server job announcements, which are not tied to a page, across sessions", () => {
    const queue = createAnnouncementQueue();
    queue.add({ message: "Proses lama.", session: 1 });
    queue.add({ message: "Hasil OSINT siap." });
    expect(queue.next(3)).toBe("Hasil OSINT siap.");
  });

  it("forgets everything when the voice session is switched off", () => {
    const queue = createAnnouncementQueue();
    queue.add({ message: "Hasil OSINT siap." });
    queue.clear();
    expect(queue.next(1)).toBeNull();
  });
});
