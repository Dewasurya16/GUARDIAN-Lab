import { Resend } from "resend";
import { getEmailConfig, type EmailConfig } from "./config";
import { EMAIL_LOGO_CONTENT_ID, EMAIL_LOGO_FILE_NAME, EMAIL_LOGO_PNG_BASE64 } from "./logo";

export class EmailNotConfiguredError extends Error {
  constructor() {
    super("Email is not configured: set RESEND_API_KEY and EMAIL_FROM");
    this.name = "EmailNotConfiguredError";
  }
}

/** Resend refused or could not be reached. The message is for logs only, never for the browser. */
export class EmailSendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailSendError";
  }
}

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  /** Explicit MIME type (e.g. "image/png" or "application/pdf") for reliable inline/file rendering. */
  contentType?: string;
  /** Set for an inline image the HTML shows with `cid:<contentId>`. */
  contentId?: string;
}

const LOGO_ATTACHMENT: EmailAttachment = {
  filename: EMAIL_LOGO_FILE_NAME,
  content: Buffer.from(EMAIL_LOGO_PNG_BASE64, "base64"),
  contentType: "image/png",
  contentId: EMAIL_LOGO_CONTENT_ID,
};

function withInlineLogo(email: OutgoingEmail): EmailAttachment[] {
  const files = email.attachments ?? [];
  if (!email.html.includes(`cid:${EMAIL_LOGO_CONTENT_ID}`)) return files;
  return [...files.filter((file) => file.contentId !== EMAIL_LOGO_CONTENT_ID), LOGO_ATTACHMENT];
}

export interface OutgoingEmail {
  to: string[];
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
}

export interface EmailTransport {
  send(config: EmailConfig, email: OutgoingEmail): Promise<{ id: string }>;
}

// Resend caps one message at 50 recipients. Recipients are all internal analysts, so sharing
// the `to` line is acceptable and keeps us far below Resend's default 2 requests per second.
const MAX_RECIPIENTS_PER_MESSAGE = 50;

const resendTransport: EmailTransport = {
  async send(config, email) {
    const { data, error } = await new Resend(config.apiKey).emails.send({
      from: config.from,
      to: email.to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      attachments: !email.attachments?.length
        ? undefined
        : email.attachments.map((file) => ({
            filename: file.filename,
            content: file.content,
            contentType: file.contentType,
            contentId: file.contentId,
          })),
    });
    if (error || !data) throw new EmailSendError(`Resend rejected the message: ${error?.message ?? "no response"}`);
    return { id: data.id };
  },
};

let transport: EmailTransport = resendTransport;

/** Tests swap the transport so no real request leaves the machine. */
export function setEmailTransportForTests(next: EmailTransport | null): void {
  transport = next ?? resendTransport;
}

export async function sendEmail(email: OutgoingEmail): Promise<{ ids: string[] }> {
  const config = getEmailConfig();
  if (!config) throw new EmailNotConfiguredError();
  if (email.to.length === 0) return { ids: [] };

  const attachments = withInlineLogo(email);
  const ids: string[] = [];
  for (let start = 0; start < email.to.length; start += MAX_RECIPIENTS_PER_MESSAGE) {
    const batch = email.to.slice(start, start + MAX_RECIPIENTS_PER_MESSAGE);
    try {
      ids.push((await transport.send(config, { ...email, to: batch, attachments })).id);
    } catch (error) {
      if (error instanceof EmailSendError) throw error;
      throw new EmailSendError(error instanceof Error ? error.message : String(error));
    }
  }
  return { ids };
}
