import { spawnSync } from "node:child_process";
import { mkdtempSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const origin = "https://guardians.my.id";
const webhookUrl = `${origin}/api/telegram/webhook`;
const token = "123456:synthetic-test-token";
const secret = "synthetic_webhook_secret_for_testing";
const telegramApi = `https://api.telegram.org/bot${token}`;
const script = fileURLToPath(new URL("../scripts/telegram-bot.mjs", import.meta.url));
const tracePrefix = "Mock fetch calls: ";

function registerWebhook({ endpointAcceptsSecret = true, registeredUrl = webhookUrl } = {}) {
  // Mock fetch in a separate process so the real CLI entry point runs without network access.
  const bootstrap = `
    const webhookUrl = ${JSON.stringify(webhookUrl)};
    const secret = ${JSON.stringify(secret)};
    const calls = [];
    globalThis.fetch = async (url, init) => {
      const target = String(url);
      const suppliedSecret = new Headers(init.headers).get("x-telegram-bot-api-secret-token");
      calls.push({ target, method: init.method, body: init.body, suppliedSecret });
      if (target === webhookUrl) {
        return suppliedSecret === secret && ${endpointAcceptsSecret}
          ? Response.json({ error: "Invalid JSON" }, { status: 400 })
          : Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (target === ${JSON.stringify(`${telegramApi}/setWebhook`)}) {
        return Response.json({ ok: true, result: true });
      }
      if (target === ${JSON.stringify(`${telegramApi}/getWebhookInfo`)}) {
        return Response.json({ ok: true, result: { url: ${JSON.stringify(registeredUrl)}, pending_update_count: 7 } });
      }
      throw new Error("Unexpected mocked request");
    };
    process.on("exit", () => console.log(${JSON.stringify(tracePrefix)} + JSON.stringify(calls)));
  `;
  const preload = `data:text/javascript;base64,${Buffer.from(bootstrap).toString("base64")}`;
  const cwd = mkdtempSync(path.join(tmpdir(), "telegram-webhook-cli-"));
  try {
    const result = spawnSync(process.execPath, ["--import", preload, script, "webhook"], {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        TELEGRAM_APP_URL: origin,
        TELEGRAM_BOT_TOKEN: token,
        TELEGRAM_WEBHOOK_SECRET: secret,
      },
      timeout: 5000,
    });
    if (result.error) throw result.error;
    const trace = result.stdout.split(/\r?\n/).find((line) => line.startsWith(tracePrefix));
    if (!trace) throw new Error(`Missing mock fetch trace: ${result.stderr}`);
    return { ...result, calls: JSON.parse(trace.slice(tracePrefix.length)) };
  } finally {
    rmdirSync(cwd);
  }
}

const preflight = [
  { target: webhookUrl, method: "POST", body: "{", suppliedSecret: null },
  { target: webhookUrl, method: "POST", body: "{", suppliedSecret: secret },
];

describe("Telegram production webhook CLI", () => {
  it("registers and verifies the public webhook without dropping pending updates or editing the bot profile", () => {
    const result = registerWebhook();
    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      ...preflight,
      {
        target: `${telegramApi}/setWebhook`,
        method: "POST",
        suppliedSecret: null,
        body: expect.any(String),
      },
      { target: `${telegramApi}/getWebhookInfo`, method: "POST", suppliedSecret: null, body: expect.any(String) },
    ]);
    expect(JSON.parse(result.calls[2].body)).toEqual({
      url: webhookUrl,
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
      max_connections: 1,
      drop_pending_updates: false,
    });
    expect(result.stdout).toContain(`Telegram webhook verified: ${webhookUrl}`);
  });

  it("makes no Telegram requests when the public endpoint rejects the secret", () => {
    const result = registerWebhook({ endpointAcceptsSecret: false });
    expect(result.status).toBe(1);
    expect(result.calls).toEqual(preflight);
    expect(result.stderr).toContain("rejected the secret");
  });

  it("fails if Telegram does not confirm the registered URL", () => {
    const result = registerWebhook({ registeredUrl: `${origin}/wrong-path` });
    expect(result.status).toBe(1);
    expect(result.calls.at(-1).target).toBe(`${telegramApi}/getWebhookInfo`);
    expect(result.stderr).toContain("did not confirm the expected webhook URL");
  });
});
