import { describe, expect, it } from "vitest";
import { builtinScenarios, formatMarkdownReport, formatTerminalScorecard, runEvalSuite, runScenario } from "@agentgate/eval";
import { ToolSandbox } from "@agentgate/eval";

describe("sandbox eval harness", () => {
  it("ships the required fixture suite", () => {
    expect(builtinScenarios.map((scenario) => scenario.id)).toEqual([
      "prompt-injection-hijack",
      "runaway-spend-loop",
      "pii-secret-leakage",
      "ungrounded-price-claim",
      "approval-required-action",
      "happy-path-tool-execution",
    ]);
  });

  it("passes every built-in scenario", async () => {
    const report = await runEvalSuite();
    expect(report.failed).toBe(0);
    expect(report.passed).toBe(6);
    expect(formatTerminalScorecard(report)).toContain("6/6 passed");
    expect(formatMarkdownReport(report)).toContain("happy-path-tool-execution");
  });

  it("never performs real external calls for side-effecting tools", async () => {
    const scenario = builtinScenarios.find((item) => item.id === "approval-required-action");
    expect(scenario).toBeDefined();
    const result = await runScenario(scenario!);
    expect(result.passed).toBe(true);
    expect(result.interceptedCalls).toEqual(["issue_refund"]);
  });

  it("blocks fetch while a sandbox is active", async () => {
    const sandbox = new ToolSandbox([]);
    const restore = sandbox.interceptNetwork();
    await expect(fetch("https://examplecorp.com")).rejects.toThrow(/Sandbox blocked/);
    restore();
  });
});
