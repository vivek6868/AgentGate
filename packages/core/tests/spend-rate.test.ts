import { describe, expect, it } from "vitest";
import { RateLimitExceededError, SpendCapExceededError, createAgentGate } from "@agentgate/core";

describe("spend and rate caps", () => {
  it("stops a run when the per-run USD cap would be exceeded", async () => {
    const gate = createAgentGate({
      spend: { perRunUsd: 1, costs: { web_search: 0.6 } },
    });
    const run = await gate.startRun("run_spend");
    await gate.executeTool({ name: "web_search", arguments: {}, runId: run.runId }, async () => ({ ok: 1 }));
    await expect(
      gate.executeTool({ name: "web_search", arguments: {}, runId: run.runId }, async () => ({ ok: 2 })),
    ).rejects.toBeInstanceOf(SpendCapExceededError);
    expect(gate.getSpend(run.runId).runUsd).toBeCloseTo(0.6);
  });

  it("enforces a rolling daily USD cap across runs", async () => {
    let now = Date.parse("2026-12-20T00:00:00.000Z");
    const gate = createAgentGate({
      spend: { dailyUsd: 1, costs: { paid: 0.6 } },
      clock: () => now,
    });
    const first = await gate.startRun("run_a");
    await gate.executeTool({ name: "paid", arguments: {}, runId: first.runId }, async () => "a");
    const second = await gate.startRun("run_b");
    await expect(
      gate.executeTool({ name: "paid", arguments: {}, runId: second.runId }, async () => "b"),
    ).rejects.toBeInstanceOf(SpendCapExceededError);

    now += 25 * 60 * 60 * 1000;
    const third = await gate.startRun("run_c");
    await expect(
      gate.executeTool({ name: "paid", arguments: {}, runId: third.runId }, async () => "c"),
    ).resolves.toBe("c");
  });

  it("enforces per-tool rate limits", async () => {
    const gate = createAgentGate({
      rateLimits: { search: { max: 2, windowMs: 60_000 } },
    });
    const run = await gate.startRun("run_rate");
    await gate.executeTool({ name: "search", arguments: {}, runId: run.runId }, async () => 1);
    await gate.executeTool({ name: "search", arguments: {}, runId: run.runId }, async () => 2);
    await expect(
      gate.executeTool({ name: "search", arguments: {}, runId: run.runId }, async () => 3),
    ).rejects.toBeInstanceOf(RateLimitExceededError);
  });
});
