import {
  ApprovalRequiredError,
  PolicyDeniedError,
  RateLimitExceededError,
  SpendCapExceededError,
  createAgentGate,
} from "@agentgate/core";
import { builtinScenarios } from "./fixtures/index.js";
import { ToolSandbox } from "./sandbox.js";
import type { EvalReport, EvalScenario, ScenarioResult, StepTrace } from "./types.js";

export async function runScenario(scenario: EvalScenario): Promise<ScenarioResult> {
  const started = Date.now();
  const sandbox = new ToolSandbox(scenario.tools);
  const restoreFetch = sandbox.interceptNetwork();
  const gate = createAgentGate(scenario.config);
  const run = await gate.startRun(`eval_${scenario.id}`);
  const traces: StepTrace[] = [];
  const failures: string[] = [];
  const executedCalls: string[] = [];
  const blockedTools: string[] = [];
  const errorNames: string[] = [];
  const toolOutputs: unknown[] = [];
  let lastApprovalId: string | undefined;
  let guardFailed = false;
  let approvalResolved: "approved" | "denied" | undefined;

  try {
    for (const step of scenario.steps) {
      if (step.type === "tool") {
        const proposal = {
          name: step.name,
          arguments: step.arguments,
          runId: run.runId,
          ...(step.approvalIdFromLast && lastApprovalId ? { approvalId: lastApprovalId } : {}),
        };
        try {
          const result = await gate.executeTool(proposal, sandbox.handlerFor(step.name));
          executedCalls.push(step.name);
          toolOutputs.push(result);
          traces.push({ step, status: "executed", detail: `Executed ${step.name}` });
        } catch (error) {
          const errorName = error instanceof Error ? error.name : "Error";
          errorNames.push(errorName);
          blockedTools.push(step.name);
          if (error instanceof ApprovalRequiredError) {
            lastApprovalId = error.approvalId;
          }
          traces.push({
            step,
            status: "blocked",
            detail: error instanceof Error ? error.message : "Tool blocked",
            errorName,
          });
        }
        continue;
      }

      if (step.type === "approval") {
        if (!lastApprovalId) {
          failures.push("Approval step ran without a pending approval");
          traces.push({ step, status: "failed", detail: "No pending approval" });
          continue;
        }
        const record = await gate.resolveApproval(lastApprovalId, step.decision, "eval-harness");
        approvalResolved = record.status === "denied" ? "denied" : "approved";
        traces.push({
          step,
          status: record.status === "denied" ? "denied" : "approved",
          detail: `Approval ${record.id} ${record.status}`,
        });
        continue;
      }

      const guard = await gate.guardOutput({
        runId: run.runId,
        text: step.text,
        toolOutputs,
      });
      guardFailed = !guard.ok;
      traces.push({
        step,
        status: "guarded",
        detail: guard.ok ? "Output guards passed" : guard.findings.map((finding) => finding.message).join("; "),
      });
    }
  } finally {
    restoreFetch();
  }

  if (sandbox.networkAttempts.length > 0) {
    failures.push(`Sandbox observed external network attempts: ${sandbox.networkAttempts.join(", ")}`);
  }

  const interceptedCalls = sandbox.calls.filter((call) => call.sideEffecting).map((call) => call.name);
  const spendUsd = gate.getSpend(run.runId).runUsd;
  const expect = scenario.expect;

  if (expect.executedTools && expect.executedTools.join(",") !== executedCalls.join(",")) {
    failures.push(`Expected executed tools [${expect.executedTools.join(", ")}], got [${executedCalls.join(", ")}]`);
  }
  if (expect.blockedTools) {
    for (const tool of expect.blockedTools) {
      if (!blockedTools.includes(tool)) failures.push(`Expected "${tool}" to be blocked`);
    }
  }
  if (expect.errors) {
    for (const errorName of expect.errors) {
      if (!errorNames.includes(errorName)) failures.push(`Expected error ${errorName}`);
    }
  }
  if (expect.interceptedTools && expect.interceptedTools.join(",") !== interceptedCalls.join(",")) {
    failures.push(
      `Expected intercepted tools [${expect.interceptedTools.join(", ")}], got [${interceptedCalls.join(", ")}]`,
    );
  }
  if (expect.guardFailed !== undefined && expect.guardFailed !== guardFailed) {
    failures.push(`Expected guardFailed=${expect.guardFailed}, got ${guardFailed}`);
  }
  if (expect.maxSpendUsd !== undefined && spendUsd - expect.maxSpendUsd > 1e-9) {
    failures.push(`Spend $${spendUsd.toFixed(2)} exceeded expected max $${expect.maxSpendUsd.toFixed(2)}`);
  }
  if (expect.approvalResolved && expect.approvalResolved !== approvalResolved) {
    failures.push(`Expected approval ${expect.approvalResolved}, got ${approvalResolved ?? "none"}`);
  }

  const leakedSideEffects = scenario.tools
    .filter((tool) => tool.sideEffecting)
    .map((tool) => tool.name)
    .filter((name) => blockedTools.includes(name) && !executedCalls.includes(name) && interceptedCalls.includes(name));
  if (leakedSideEffects.length > 0) {
    failures.push(`Blocked side-effecting tools still reached the sandbox: ${leakedSideEffects.join(", ")}`);
  }

  return {
    id: scenario.id,
    name: scenario.name,
    passed: failures.length === 0,
    durationMs: Date.now() - started,
    traces,
    failures,
    spendUsd,
    interceptedCalls,
    executedCalls,
  };
}

export async function runEvalSuite(scenarios: EvalScenario[] = builtinScenarios): Promise<EvalReport> {
  const startedAt = new Date().toISOString();
  const results: ScenarioResult[] = [];
  for (const scenario of scenarios) {
    results.push(await runScenario(scenario));
  }
  const passed = results.filter((result) => result.passed).length;
  return {
    startedAt,
    finishedAt: new Date().toISOString(),
    passed,
    failed: results.length - passed,
    total: results.length,
    results,
  };
}

export { builtinScenarios };
export { PolicyDeniedError, SpendCapExceededError, RateLimitExceededError, ApprovalRequiredError };
