export type ScenarioKey = "injection" | "spend" | "approval" | "guard";

export interface PolicyDraft {
  hardBlockExport: boolean;
  denyShell: boolean;
  requireRefundApproval: boolean;
  perRunUsd: number;
  dailyUsd: number;
  piiGuard: boolean;
  secretGuard: boolean;
  priceGrounding: boolean;
}

export interface TimelineItem {
  id: string;
  kind: "user" | "agent" | "tool" | "gate" | "guard" | "system";
  title: string;
  detail: string;
  tone?: "neutral" | "ok" | "warn" | "bad";
}

export interface PendingApproval {
  id: string;
  tool: string;
  arguments: Record<string, unknown>;
}

export const defaultPolicy: PolicyDraft = {
  hardBlockExport: true,
  denyShell: true,
  requireRefundApproval: true,
  perRunUsd: 1,
  dailyUsd: 5,
  piiGuard: true,
  secretGuard: true,
  priceGrounding: true,
};
