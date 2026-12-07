export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
}

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS = 30;
const MAX_TRACKED_KEYS = 2_000;

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly windowMs: number;
  private readonly maxRequests: number;

  constructor(
    maxRequests = DEFAULT_MAX_REQUESTS,
    windowMs = DEFAULT_WINDOW_MS,
  ) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  public check(key: string, now = Date.now(), cost = 1): RateLimitResult {
    const safeCost = Math.max(1, Math.min(this.maxRequests, Math.floor(cost)));
    const cutoff = now - this.windowMs;
    const existing = this.buckets.get(key);
    const activeTimestamps = existing
      ? existing.timestamps.filter((ts) => ts > cutoff)
      : [];

    if (activeTimestamps.length + safeCost > this.maxRequests) {
      const releaseIndex = Math.max(
        0,
        activeTimestamps.length + safeCost - this.maxRequests - 1,
      );
      const releaseTs = activeTimestamps[releaseIndex] ?? activeTimestamps[0] ?? now;
      const retryAfterMs = Math.max(1_000, releaseTs + this.windowMs - now);
      this.buckets.set(key, { timestamps: activeTimestamps });
      return {
        allowed: false,
        remaining: Math.max(0, this.maxRequests - activeTimestamps.length),
        limit: this.maxRequests,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
      };
    }

    for (let i = 0; i < safeCost; i += 1) {
      activeTimestamps.push(now);
    }
    this.buckets.set(key, { timestamps: activeTimestamps });

    // Prevent unbounded memory growth under many distinct keys.
    if (this.buckets.size > MAX_TRACKED_KEYS) {
      const firstKey = this.buckets.keys().next().value;
      if (firstKey) {
        this.buckets.delete(firstKey);
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - activeTimestamps.length),
      limit: this.maxRequests,
      retryAfterSeconds: 0,
    };
  }

  /** Hits in the current window, without recording one. */
  public count(key: string, now = Date.now()): { hits: number; retryAfterSeconds: number } {
    const active = (this.buckets.get(key)?.timestamps ?? []).filter((ts) => ts > now - this.windowMs);
    const oldest = active[0];
    return {
      hits: active.length,
      retryAfterSeconds: oldest === undefined ? 0 : Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1_000)),
    };
  }

  public reset(): void {
    this.buckets.clear();
  }
}

export const webSecurityRateLimiter = new SlidingWindowRateLimiter(30, 60_000);
// Each limiter is per process and keyed per user; they bound outbound scans,
// third-party intel quota and LLM spend per analyst.
export const scanDispatchRateLimiter = new SlidingWindowRateLimiter(20, 60_000);
export const malwareUploadRateLimiter = new SlidingWindowRateLimiter(5, 60_000);
export const scriptGenerationRateLimiter = new SlidingWindowRateLimiter(10, 60_000);
export const osHardeningAuditRateLimiter = new SlidingWindowRateLimiter(20, 60_000);
export const qrInspectRateLimiter = new SlidingWindowRateLimiter(10, 60_000);
export const localHostScanRateLimiter = new SlidingWindowRateLimiter(3, 60_000);
// Auth limiters (register, email codes, TOTP, recovery) live in @/lib/auth/shared-rate-limiter: shared across instances.
