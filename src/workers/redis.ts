import type { ConnectionOptions } from "bullmq";
import IORedis from "ioredis";
import { getServerEnv } from "@/lib/env";

/**
 * Builds BullMQ-compatible Redis connection options parsed from `REDIS_URL`.
 * `maxRetriesPerRequest: null` is required by BullMQ blocking commands.
 */
export function createBullMqConnectionOptions(
  redisUrl: string = getServerEnv().REDIS_URL,
): ConnectionOptions {
  const parsed = new URL(redisUrl);
  const dbPath = parsed.pathname.replace(/^\//, "");
  const dbIndex = dbPath.length > 0 ? Number(dbPath) : 0;

  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
    username: parsed.username || undefined,
    password: parsed.password || undefined,
    db: Number.isInteger(dbIndex) && dbIndex >= 0 ? dbIndex : 0,
    tls: parsed.protocol === "rediss:" ? {} : undefined,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

export function createRedisClient(
  redisUrl: string = getServerEnv().REDIS_URL,
): IORedis {
  return new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}
