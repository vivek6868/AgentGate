import { SpendCapExceededError } from "./errors.js";
import type { SpendConfig, SpendSnapshot } from "./types.js";

interface SpendEvent {
  ts: number;
  runId: string;
  tool: string;
  usd: number;
}

export class SpendTracker {
  private readonly events: SpendEvent[] = [];
  private readonly runTotals = new Map<string, number>();

  constructor(
    private readonly config: SpendConfig | undefined,
    private readonly clock: () => number,
  ) {}

  costFor(tool: string): number {
    return this.config?.costs?.[tool] ?? this.config?.defaultCostUsd ?? 0;
  }

  snapshot(runId: string): SpendSnapshot {
    const snapshot: SpendSnapshot = {
      runId,
      runUsd: this.runTotals.get(runId) ?? 0,
      dailyUsd: this.dailyTotal(),
    };
    if (this.config?.perRunUsd !== undefined) snapshot.perRunCapUsd = this.config.perRunUsd;
    if (this.config?.dailyUsd !== undefined) snapshot.dailyCapUsd = this.config.dailyUsd;
    return snapshot;
  }

  assertCanSpend(runId: string, tool: string): number {
    const cost = this.costFor(tool);
    const nextRun = (this.runTotals.get(runId) ?? 0) + cost;
    const nextDaily = this.dailyTotal() + cost;

    if (this.config?.perRunUsd !== undefined && nextRun > this.config.perRunUsd + Number.EPSILON) {
      throw new SpendCapExceededError(
        `Per-run spend cap of $${this.config.perRunUsd.toFixed(2)} would be exceeded by "${tool}" ($${nextRun.toFixed(2)}).`,
        { capUsd: this.config.perRunUsd, attemptedUsd: nextRun, scope: "run", runId, tool },
      );
    }

    if (this.config?.dailyUsd !== undefined && nextDaily > this.config.dailyUsd + Number.EPSILON) {
      throw new SpendCapExceededError(
        `Daily spend cap of $${this.config.dailyUsd.toFixed(2)} would be exceeded by "${tool}" ($${nextDaily.toFixed(2)}).`,
        { capUsd: this.config.dailyUsd, attemptedUsd: nextDaily, scope: "daily", runId, tool },
      );
    }

    return cost;
  }

  record(runId: string, tool: string, usd: number): SpendSnapshot {
    this.events.push({ ts: this.clock(), runId, tool, usd });
    this.runTotals.set(runId, roundUsd((this.runTotals.get(runId) ?? 0) + usd));
    return this.snapshot(runId);
  }

  private dailyTotal(): number {
    const cutoff = this.clock() - 24 * 60 * 60 * 1000;
    return roundUsd(this.events.filter((event) => event.ts >= cutoff).reduce((sum, event) => sum + event.usd, 0));
  }
}

function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}
