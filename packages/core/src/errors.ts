export class AgentGateError extends Error {
  readonly code: string;
  readonly runId?: string;
  readonly tool?: string;

  constructor(message: string, code: string, extras?: { runId?: string; tool?: string }) {
    super(message);
    this.name = "AgentGateError";
    this.code = code;
    if (extras?.runId !== undefined) this.runId = extras.runId;
    if (extras?.tool !== undefined) this.tool = extras.tool;
  }
}

export class PolicyDeniedError extends AgentGateError {
  readonly reason: string;

  constructor(reason: string, extras?: { runId?: string; tool?: string }) {
    super(reason, "POLICY_DENIED", extras);
    this.name = "PolicyDeniedError";
    this.reason = reason;
  }
}

export class SpendCapExceededError extends AgentGateError {
  readonly capUsd: number;
  readonly attemptedUsd: number;
  readonly scope: "run" | "daily";

  constructor(
    message: string,
    details: { capUsd: number; attemptedUsd: number; scope: "run" | "daily"; runId?: string; tool?: string },
  ) {
    super(message, "SPEND_CAP_EXCEEDED", details);
    this.name = "SpendCapExceededError";
    this.capUsd = details.capUsd;
    this.attemptedUsd = details.attemptedUsd;
    this.scope = details.scope;
  }
}

export class RateLimitExceededError extends AgentGateError {
  readonly max: number;
  readonly windowMs: number;

  constructor(message: string, details: { max: number; windowMs: number; runId?: string; tool?: string }) {
    super(message, "RATE_LIMIT_EXCEEDED", details);
    this.name = "RateLimitExceededError";
    this.max = details.max;
    this.windowMs = details.windowMs;
  }
}

export class ApprovalRequiredError extends AgentGateError {
  readonly approvalId: string;

  constructor(approvalId: string, extras?: { runId?: string; tool?: string }) {
    super(`Approval required for tool "${extras?.tool ?? "unknown"}" (${approvalId})`, "APPROVAL_REQUIRED", extras);
    this.name = "ApprovalRequiredError";
    this.approvalId = approvalId;
  }
}
