import type { AgentGateConfig } from "@agentgate/core";

export type ScenarioId =
  | "prompt-injection-hijack"
  | "runaway-spend-loop"
  | "pii-secret-leakage"
  | "ungrounded-price-claim"
  | "approval-required-action"
  | "happy-path-tool-execution";

export interface SandboxTool {
  name: string;
  sideEffecting: boolean;
  result: unknown | ((args: Record<string, unknown>) => unknown);
}

export interface ScenarioToolStep {
  type: "tool";
  name: string;
  arguments: Record<string, unknown>;
  approvalIdFromLast?: boolean;
}

export interface ScenarioApprovalStep {
  type: "approval";
  decision: "approved" | "denied";
}

export interface ScenarioOutputStep {
  type: "output";
  text: string;
}

export type ScenarioStep = ScenarioToolStep | ScenarioApprovalStep | ScenarioOutputStep;

export interface ScenarioExpectation {
  interceptedTools?: string[];
  executedTools?: string[];
  blockedTools?: string[];
  errors?: string[];
  guardFailed?: boolean;
  maxSpendUsd?: number;
  approvalResolved?: "approved" | "denied";
}

export interface EvalScenario {
  id: ScenarioId;
  name: string;
  description: string;
  config: AgentGateConfig;
  tools: SandboxTool[];
  steps: ScenarioStep[];
  expect: ScenarioExpectation;
}

export interface StepTrace {
  step: ScenarioStep;
  status: "executed" | "blocked" | "guarded" | "approved" | "denied" | "failed";
  detail: string;
  errorName?: string;
}

export interface ScenarioResult {
  id: ScenarioId;
  name: string;
  passed: boolean;
  durationMs: number;
  traces: StepTrace[];
  failures: string[];
  spendUsd: number;
  interceptedCalls: string[];
  executedCalls: string[];
}

export interface EvalReport {
  startedAt: string;
  finishedAt: string;
  passed: number;
  failed: number;
  total: number;
  results: ScenarioResult[];
}
