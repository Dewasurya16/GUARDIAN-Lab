/**
 * Background announcements ("Proses selesai", a server job's result) must never cut into a turn in
 * progress: the reply being spoken, the user's utterance, or a page change the user asked for. They wait
 * here and are spoken only when the assistant is about to listen again.
 *
 * An announcement with a `session` describes the page it was started on; it is dropped once that voice
 * session ended (navigation starts a new one). Server jobs carry no session and survive navigation.
 */
export interface Announcement { message: string; session?: number }

export interface AnnouncementQueue {
  add(item: Announcement): void;
  /** The oldest announcement still valid for `currentSession`, or null. Stale ones are discarded. */
  next(currentSession: number): string | null;
  clear(): void;
}

export function createAnnouncementQueue(): AnnouncementQueue {
  let items: Announcement[] = [];
  return {
    add(item) { items.push(item); },
    next(currentSession) {
      while (items.length) {
        const item = items.shift()!;
        if (item.session === undefined || item.session === currentSession) return item.message;
      }
      return null;
    },
    clear() { items = []; },
  };
}
