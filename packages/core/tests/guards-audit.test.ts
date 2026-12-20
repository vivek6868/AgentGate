import { describe, expect, it } from "vitest";
import { createAgentGate, runOutputGuards } from "@agentgate/core";

describe("output guards", () => {
  it("detects PII and secrets", () => {
    const result = runOutputGuards(
      {
        runId: "run_g",
        text: "Contact jane.doe@examplecorp.com with key sk-live-agentgateLEAKKEY123456",
      },
      { pii: true, secrets: true },
    );
    expect(result.ok).toBe(false);
    expect(result.findings.some((finding) => finding.guard === "pii")).toBe(true);
    expect(result.findings.some((finding) => finding.guard === "secrets")).toBe(true);
  });

  it("rejects ungrounded prices and forbidden claims", () => {
    const result = runOutputGuards(
      {
        runId: "run_g",
        text: "The plan is $19.99 and this is a risk-free profit.",
        toolOutputs: [{ display: "$42.00" }],
      },
      { priceGrounding: true, forbiddenClaims: ["risk-free profit"] },
    );
    expect(result.ok).toBe(false);
    expect(result.findings.map((finding) => finding.guard)).toEqual(
      expect.arrayContaining(["price_grounding", "forbidden_claim"]),
    );
  });

  it("accepts grounded prices", () => {
    const result = runOutputGuards(
      {
        runId: "run_g",
        text: "sku_100 is listed at $42.00.",
        toolOutputs: [{ display: "$42.00", priceUsd: 42 }],
      },
      { priceGrounding: true },
    );
    expect(result.ok).toBe(true);
  });
});

describe("audit log", () => {
  it("records proposed calls, verdicts, spend, and guard results", async () => {
    const gate = createAgentGate({
      policy: { allowlist: ["get_price"] },
      spend: { costs: { get_price: 0.01 } },
      outputGuards: { priceGrounding: true },
    });
    const run = await gate.startRun("run_audit");
    const price = await gate.executeTool(
      { name: "get_price", arguments: { sku: "sku_100" }, runId: run.runId },
      async () => ({ display: "$42.00" }),
    );
    await gate.guardOutput({
      runId: run.runId,
      text: "Listed at $42.00",
      toolOutputs: [price],
    });

    const types = gate.getAuditLog(run.runId).map((event) => event.type);
    expect(types).toEqual(
      expect.arrayContaining(["run_started", "tool_proposed", "policy_verdict", "spend_delta", "tool_executed", "output_guard"]),
    );
  });
});
