export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type ToolSource = "openai" | "anthropic" | "mcp" | "direct";

export interface ToolCallProposal {
  id?: string;
  name: string;
  arguments: Record<string, unknown>;
  runId: string;
  source?: ToolSource;
  approvalId?: string;
}

export type ArgumentType = "string" | "number" | "boolean" | "object" | "array";

export interface ArgumentRule {
  path: string;
  required?: boolean;
  type?: ArgumentType;
  maxLength?: number;
  min?: number;
  max?: number;
  enum?: Array<string | number | boolean>;
  pattern?: string;
  message?: string;
}

export interface PolicyConfig {
  allowlist?: string[];
  denylist?: string[];
  hardBlocked?: string[];
  argumentRules?: Record<string, ArgumentRule[]>;
  approvalRequired?: string[];
}

export interface SpendConfig {
  perRunUsd?: number;
  dailyUsd?: number;
  defaultCostUsd?: number;
  costs?: Record<string, number>;
}

export interface RateLimitRule {
  max: number;
  windowMs: number;
}

export interface KnowledgeBoundaryConfig {
  forbiddenTopics?: string[];
  allowedFacts?: string[];
}

export interface OutputGuardConfig {
  pii?: boolean;
  secrets?: boolean;
  priceGrounding?: boolean;
  factGrounding?: boolean;
  forbiddenClaims?: string[];
  knowledgeBoundary?: KnowledgeBoundaryConfig;
}

export interface ApprovalRecord {
  id: string;
  runId: string;
  tool: string;
  arguments: Record<string, unknown>;
  status: "pending" | "approved" | "denied";
  createdAt: string;
  resolvedAt?: string;
  actor?: string;
  webhookDispatched: boolean;
  webhookError?: string;
}

export interface ApprovalStore {
  create(record: ApprovalRecord): Promise<void>;
  get(id: string): Promise<ApprovalRecord | undefined>;
  update(id: string, patch: Partial<ApprovalRecord>): Promise<void>;
  list(runId?: string): Promise<ApprovalRecord[]>;
}

export interface ApprovalConfig {
  webhookUrl?: string;
  webhookSecret?: string;
  store?: ApprovalStore;
  fetchImpl?: typeof fetch;
}

export type AuditEventType =
  | "run_started"
  | "tool_proposed"
  | "policy_verdict"
  | "spend_delta"
  | "rate_limit"
  | "approval_requested"
  | "approval_resolved"
  | "tool_executed"
  | "tool_failed"
  | "output_guard";

export interface AuditEvent {
  id: string;
  ts: string;
  runId: string;
  type: AuditEventType;
  payload: Record<string, unknown>;
}

export interface AuditSink {
  write(event: AuditEvent): void | Promise<void>;
}

export interface AuditConfig {
  sink?: AuditSink;
  sinks?: AuditSink[];
}

export interface AgentGateConfig {
  policy?: PolicyConfig;
  spend?: SpendConfig;
  rateLimits?: Record<string, RateLimitRule>;
  approvals?: ApprovalConfig;
  outputGuards?: OutputGuardConfig;
  audit?: AuditConfig;
  clock?: () => number;
}

export type PolicyCode =
  | "allowed"
  | "allowlist"
  | "denylist"
  | "hard_blocked"
  | "argument_rule"
  | "approval_required"
  | "approval_denied"
  | "spend"
  | "rate_limit";

export interface PolicyVerdict {
  allowed: boolean;
  code: PolicyCode;
  reason: string;
}

export interface GateDecision {
  verdict: PolicyVerdict;
  approval?: ApprovalRecord;
}

export interface SpendSnapshot {
  runId: string;
  runUsd: number;
  dailyUsd: number;
  perRunCapUsd?: number;
  dailyCapUsd?: number;
}

export interface OutputGuardFinding {
  guard: "pii" | "secrets" | "price_grounding" | "fact_grounding" | "forbidden_claim" | "knowledge_boundary";
  message: string;
  evidence?: string;
}

export interface OutputGuardInput {
  runId: string;
  text: string;
  toolOutputs?: unknown[];
}

export interface OutputGuardResult {
  ok: boolean;
  findings: OutputGuardFinding[];
}

export interface RunContext {
  runId: string;
  startedAt: string;
}

export type ToolHandler<TArgs = Record<string, unknown>, TResult = unknown> = (
  args: TArgs,
) => TResult | Promise<TResult>;

export interface OpenAIToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface OpenAIToolDefinition {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
  execute?: ToolHandler;
}

export interface AnthropicToolUse {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface AnthropicToolDefinition {
  name: string;
  description?: string;
  input_schema?: Record<string, unknown>;
  execute?: ToolHandler;
}

export interface McpToolRequest {
  name: string;
  arguments?: Record<string, unknown>;
}

export interface McpToolResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}
