import { RateLimitExceededError } from "./errors.js";
import type { RateLimitRule } from "./types.js";

export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly rules: Record<string, RateLimitRule> | undefined,
    private readonly clock: () => number,
  ) {}

  assertAllowed(tool: string, runId: string): void {
    const rule = this.rules?.[tool];
    if (!rule) return;

    const now = this.clock();
    const windowStart = now - rule.windowMs;
    const recent = (this.hits.get(tool) ?? []).filter((ts) => ts > windowStart);
    if (recent.length >= rule.max) {
      throw new RateLimitExceededError(
        `Rate limit exceeded for "${tool}": max ${rule.max} calls per ${rule.windowMs}ms.`,
        { max: rule.max, windowMs: rule.windowMs, runId, tool },
      );
    }
    recent.push(now);
    this.hits.set(tool, recent);
  }
}
