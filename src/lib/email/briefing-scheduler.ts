import fs from "node:fs";
import path from "node:path";
import { composeBriefingEmail } from "@/features/command-center/briefing-email";
import { createChildLogger } from "@/lib/logger";
import { sendEmail } from "./client";
import { getEmailConfig } from "./config";
import { activeAnalystEmails } from "./recipients";

const logger = createChildLogger({ component: "briefing-scheduler" });

const CHECK_EVERY_MS = 60_000;
const RETRY_AFTER_MS = 15 * 60_000;
const BRIEFING_DAYS = 7;

const WIB_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/** Today's date in WIB ("YYYY-MM-DD") when the send time has passed and today's briefing is not out yet. */
export function dueBriefingDate(now: Date, sendTime: string, lastSentDate: string | null): string | null {
  const parts = Object.fromEntries(WIB_PARTS.formatToParts(now).map((part) => [part.type, part.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  if (lastSentDate === today) return null;
  return `${parts.hour}:${parts.minute}` >= sendTime ? today : null;
}

export interface BriefingMarkerStore {
  read(): string | null;
  write(date: string): void;
}

/** The last sent date lives on disk so a restart after 07:00 does not send the same day twice (spec E7). */
export function fileMarkerStore(file = path.join(process.cwd(), ".data", "email", "briefing.json")): BriefingMarkerStore {
  return {
    read() {
      try {
        const value = (JSON.parse(fs.readFileSync(file, "utf8")) as { lastSentDate?: unknown }).lastSentDate;
        return typeof value === "string" ? value : null;
      } catch {
        return null;
      }
    },
    write(date) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ lastSentDate: date }), "utf8");
    },
  };
}

export interface BriefingTickDeps {
  now: () => Date;
  marker: BriefingMarkerStore;
  recipients: () => Promise<string[]>;
  compose: typeof composeBriefingEmail;
  send: typeof sendEmail;
}

const defaultDeps: BriefingTickDeps = {
  now: () => new Date(),
  marker: fileMarkerStore(),
  recipients: activeAnalystEmails,
  compose: composeBriefingEmail,
  send: sendEmail,
};

let retryNotBefore = 0;

/** One scheduler step. Returns what happened, for logs and tests; never throws. */
export async function briefingTick(deps: BriefingTickDeps = defaultDeps): Promise<"off" | "not_due" | "waiting_retry" | "no_recipients" | "sent" | "failed"> {
  try {
    const config = getEmailConfig();
    if (!config?.briefingTime) return "off";
    const now = deps.now();
    const date = dueBriefingDate(now, config.briefingTime, deps.marker.read());
    if (!date) return "not_due";
    if (now.getTime() < retryNotBefore) return "waiting_retry";

    const recipients = await deps.recipients();
    if (recipients.length === 0) {
      // Marked as done: with nobody to send to, retrying every minute would only fill the log.
      deps.marker.write(date);
      logger.warn({ date }, "Daily briefing skipped: no active analyst");
      return "no_recipients";
    }
    const email = await deps.compose(BRIEFING_DAYS, "service", config.appUrl, now);
    await deps.send({ to: recipients, subject: email.subject, html: email.html, text: email.text });
    deps.marker.write(date);
    retryNotBefore = 0;
    logger.info({ date, recipients: recipients.length, withAi: email.withAi }, "Daily briefing email sent");
    return "sent";
  } catch (error) {
    // A broken mail setup should not be retried every minute; try again in 15 minutes the same day.
    retryNotBefore = deps.now().getTime() + RETRY_AFTER_MS;
    logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Daily briefing email failed");
    return "failed";
  }
}

export function resetBriefingRetryForTests(): void {
  retryNotBefore = 0;
}

const STARTED = Symbol.for("guardians.briefingScheduler");

/** Starts the minute timer once per server process, even if Next registers instrumentation twice in dev. */
export function startBriefingScheduler(): void {
  const holder = globalThis as typeof globalThis & { [STARTED]?: boolean };
  if (holder[STARTED]) return;
  holder[STARTED] = true;
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void briefingTick().finally(() => { running = false; });
  }, CHECK_EVERY_MS);
  timer.unref?.();
}
