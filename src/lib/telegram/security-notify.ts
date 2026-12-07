import { z } from "zod";
import { maskEmail } from "@/lib/email/layout";
import { createChildLogger } from "@/lib/logger";

const logger = createChildLogger({ component: "telegram-security-notify" });

// Group and channel ids are negative, so only the integer shape is checked.
const ChatIdSchema = z.string().trim().regex(/^-?\d{1,20}$/);

export interface SecurityChannelNotice {
  title: string;
  fullName: string;
  email: string;
  detail: string;
}

type SendMessage = (body: { chat_id: string; text: string; disable_web_page_preview: boolean }) => Promise<void>;

// Loaded on demand: the bot module pulls in the AI router and Supabase, which an auth route should not pay for.
const sendViaBot: SendMessage = async (body) => {
  const { telegramApi } = await import("./bot");
  await telegramApi("sendMessage", body);
};

/**
 * Tells the SOC Telegram chat about an account under attack. Optional (TELEGRAM_SECURITY_CHAT_ID) and never
 * throws: the email to the owner is the notice that matters. The chat may have many members, so the address is masked.
 */
export async function notifySecurityChannel(
  notice: SecurityChannelNotice,
  send: SendMessage = sendViaBot,
  rawChatId: string | undefined = process.env.TELEGRAM_SECURITY_CHAT_ID,
): Promise<void> {
  if (!rawChatId?.trim()) return;
  const chatId = ChatIdSchema.safeParse(rawChatId);
  if (!chatId.success) {
    logger.warn("TELEGRAM_SECURITY_CHAT_ID is not a numeric chat id; security notice skipped");
    return;
  }

  const text = [`⚠️ ${notice.title}`, `Akun: ${notice.fullName} (${maskEmail(notice.email)})`, notice.detail].join("\n");
  try {
    await send({ chat_id: chatId.data, text, disable_web_page_preview: true });
  } catch (error) {
    logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Security notice to Telegram failed");
  }
}
