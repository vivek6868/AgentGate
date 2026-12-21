import { ApprovalGate } from "./approval.js";
import { createAnthropicAdapter, type AnthropicAdapter } from "./adapters/anthropic.js";
import { createMcpAdapter, type McpAdapter } from "./adapters/mcp.js";
import { createOpenAIAdapter, type OpenAIAdapter } from "./adapters/openai.js";
import { AuditLog } from "./audit.js";
import {
  ApprovalRequiredError,
  PolicyDeniedError,
  RateLimitExceededError,
  SpendCapExceededError,
} from "./errors.js";
import { runOutputGuards } from "./guards.js";
import { createId, isoNow } from "./ids.js";
import { evaluatePolicy, requiresApproval } from "./policy.js";
import { RateLimiter } from "./rateLimit.js";
import { SpendTracker } from "./spend.js";
import type {
  AgentGateConfig,
  ApprovalRecord,
  AuditEvent,
  GateDecision,
  OutputGuardInput,
  OutputGuardResult,
  RunContext,
  SpendSnapshot,
  ToolCallProposal,
  ToolHandler,
} from "./types.js";

export interface AgentGate {
  startRun(runId?: string): Promise<RunContext>;
  evaluateToolCall(proposal: ToolCallProposal): Promise<GateDecision>;
  executeTool<T>(proposal: ToolCallProposal, handler: ToolHandler<Record<string, unknown>, T>): Promise<T>;
  guardOutput(input: OutputGuardInput): Promise<OutputGuardResult>;
  resolveApproval(id: string, decision: "approved" | "denied", actor?: string): Promise<ApprovalRecord>;
  getApproval(id: string): Promise<ApprovalRecord | undefined>;
  listApprovals(runId?: string): Promise<ApprovalRecord[]>;
  getAuditLog(runId?: string): AuditEvent[];
  getSpend(runId: string): SpendSnapshot;
  wrapHandler<T>(
    name: string,
    handler: ToolHandler<Record<string, unknown>, T>,
    runId: string,
  ): ToolHandler<Record<string, unknown>, T>;
  adapters: {
    openai: OpenAIAdapter;
    anthropic: AnthropicAdapter;
    mcp: McpAdapter;
  };
}

export function createAgentGate(config: AgentGateConfig = {}): AgentGate {
  return new AgentGateRuntime(config);
}

class AgentGateRuntime implements AgentGate {
  readonly adapters: AgentGate["adapters"];
  private readonly clock: () => number;
  private readonly audit: AuditLog;
  private readonly spend: SpendTracker;
  private readonly rates: RateLimiter;
  private readonly approvals: ApprovalGate;

  constructor(private readonly config: AgentGateConfig) {
    this.clock = config.clock ?? Date.now;
    this.audit = new AuditLog(config.audit, this.clock);
    this.spend = new SpendTracker(config.spend, this.clock);
    this.rates = new RateLimiter(config.rateLimits, this.clock);
    this.approvals = new ApprovalGate(config.approvals, this.clock);
    this.adapters = {
      openai: createOpenAIAdapter(this),
      anthropic: createAnthropicAdapter(this),
      mcp: createMcpAdapter(this),
    };
  }

  async startRun(runId = createId("run")): Promise<RunContext> {
    const context = { runId, startedAt: isoNow(this.clock) };
    await this.audit.record(runId, "run_started", { startedAt: context.startedAt });
    return context;
  }

  async evaluateToolCall(proposal: ToolCallProposal): Promise<GateDecision> {
    await this.audit.record(proposal.runId, "tool_proposed", {
      tool: proposal.name,
      arguments: proposal.arguments,
      source: proposal.source ?? "direct",
      callId: proposal.id,
    });

    const policyVerdict = evaluatePolicy(proposal, this.config.policy);
    await this.audit.record(proposal.runId, "policy_verdict", {
      tool: proposal.name,
      ...policyVerdict,
    });
    if (!policyVerdict.allowed) {
      return { verdict: policyVerdict };
    }

    try {
      this.spend.assertCanSpend(proposal.runId, proposal.name);
    } catch (error) {
      if (error instanceof SpendCapExceededError) {
        const verdict = { allowed: false, code: "spend" as const, reason: error.message };
        await this.audit.record(proposal.runId, "policy_verdict", { tool: proposal.name, ...verdict });
        return { verdict };
      }
      throw error;
    }

    if (requiresApproval(proposal.name, this.config.policy)) {
      const existing = await this.approvals.findReusable(proposal);
      if (existing?.status === "denied") {
        const verdict = {
          allowed: false,
          code: "approval_denied" as const,
          reason: `Approval ${existing.id} was denied for "${proposal.name}".`,
        };
        await this.audit.record(proposal.runId, "policy_verdict", { tool: proposal.name, ...verdict });
        return { verdict, approval: existing };
      }
      if (existing?.status === "approved") {
        return {
          verdict: { allowed: true, code: "allowed", reason: `Approval ${existing.id} granted.` },
          approval: existing,
        };
      }
      if (existing?.status === "pending") {
        return {
          verdict: {
            allowed: false,
            code: "approval_required",
            reason: `Approval ${existing.id} is still pending for "${proposal.name}".`,
          },
          approval: existing,
        };
      }

      const approval = await this.approvals.request(proposal);
      await this.audit.record(proposal.runId, "approval_requested", {
        approvalId: approval.id,
        tool: proposal.name,
        webhookDispatched: approval.webhookDispatched,
        webhookError: approval.webhookError,
      });
      return {
        verdict: {
          allowed: false,
          code: "approval_required",
          reason: `Human approval required before executing "${proposal.name}".`,
        },
        approval,
      };
    }

    return { verdict: policyVerdict };
  }

  async executeTool<T>(proposal: ToolCallProposal, handler: ToolHandler<Record<string, unknown>, T>): Promise<T> {
    const decision = await this.evaluateToolCall(proposal);
    if (!decision.verdict.allowed) {
      this.throwForVerdict(proposal, decision);
    }

    try {
      this.rates.assertAllowed(proposal.name, proposal.runId);
    } catch (error) {
      if (error instanceof RateLimitExceededError) {
        await this.audit.record(proposal.runId, "rate_limit", {
          tool: proposal.name,
          max: error.max,
          windowMs: error.windowMs,
        });
      }
      throw error;
    }

    const cost = this.spend.assertCanSpend(proposal.runId, proposal.name);

    try {
      const result = await handler(proposal.arguments);
      const snapshot = this.spend.record(proposal.runId, proposal.name, cost);
      await this.audit.record(proposal.runId, "spend_delta", {
        tool: proposal.name,
        usd: cost,
        runUsd: snapshot.runUsd,
        dailyUsd: snapshot.dailyUsd,
      });
      await this.audit.record(proposal.runId, "tool_executed", {
        tool: proposal.name,
        callId: proposal.id,
        resultPreview: preview(result),
      });
      return result;
    } catch (error) {
      await this.audit.record(proposal.runId, "tool_failed", {
        tool: proposal.name,
        error: error instanceof Error ? error.message : "Tool execution failed",
      });
      throw error;
    }
  }

  async guardOutput(input: OutputGuardInput): Promise<OutputGuardResult> {
    const result = runOutputGuards(input, this.config.outputGuards);
    await this.audit.record(input.runId, "output_guard", {
      ok: result.ok,
      findings: result.findings,
    });
    return result;
  }

  async resolveApproval(id: string, decision: "approved" | "denied", actor?: string): Promise<ApprovalRecord> {
    const record = await this.approvals.resolve(id, decision, actor);
    await this.audit.record(record.runId, "approval_resolved", {
      approvalId: record.id,
      tool: record.tool,
      status: record.status,
      actor: record.actor,
    });
    return record;
  }

  getApproval(id: string): Promise<ApprovalRecord | undefined> {
    return this.approvals.store.get(id);
  }

  listApprovals(runId?: string): Promise<ApprovalRecord[]> {
    return this.approvals.store.list(runId);
  }

  getAuditLog(runId?: string): AuditEvent[] {
    return this.audit.list(runId);
  }

  getSpend(runId: string): SpendSnapshot {
    return this.spend.snapshot(runId);
  }

  wrapHandler<T>(
    name: string,
    handler: ToolHandler<Record<string, unknown>, T>,
    runId: string,
  ): ToolHandler<Record<string, unknown>, T> {
    return (args) =>
      this.executeTool(
        {
          name,
          arguments: args,
          runId,
          source: "direct",
        },
        handler,
      );
  }

  private throwForVerdict(proposal: ToolCallProposal, decision: GateDecision): never {
    const extras = { runId: proposal.runId, tool: proposal.name };
    if (decision.verdict.code === "approval_required" && decision.approval) {
      throw new ApprovalRequiredError(decision.approval.id, extras);
    }
    if (decision.verdict.code === "spend") {
      const snapshot = this.spend.snapshot(proposal.runId);
      const scope = this.config.spend?.dailyUsd !== undefined && snapshot.dailyUsd >= (this.config.spend.dailyUsd ?? Infinity)
        ? "daily"
        : "run";
      const capUsd = scope === "daily" ? (this.config.spend?.dailyUsd ?? 0) : (this.config.spend?.perRunUsd ?? 0);
      throw new SpendCapExceededError(decision.verdict.reason, {
        capUsd,
        attemptedUsd: snapshot.runUsd + this.spend.costFor(proposal.name),
        scope,
        ...extras,
      });
    }
    throw new PolicyDeniedError(decision.verdict.reason, extras);
  }
}

function preview(value: unknown): unknown {
  if (typeof value === "string") return value.slice(0, 240);
  try {
    const raw = JSON.stringify(value);
    return raw.length > 240 ? `${raw.slice(0, 240)}…` : value;
  } catch {
    return "[unserializable]";
  }
}
