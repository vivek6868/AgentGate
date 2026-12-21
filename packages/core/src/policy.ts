import { validateArguments } from "./args.js";
import type { PolicyConfig, PolicyVerdict, ToolCallProposal } from "./types.js";

export function evaluatePolicy(proposal: ToolCallProposal, policy: PolicyConfig | undefined): PolicyVerdict {
  const tool = proposal.name;
  const hardBlocked = new Set(policy?.hardBlocked ?? []);
  const denylist = new Set(policy?.denylist ?? []);
  const allowlist = policy?.allowlist;

  if (hardBlocked.has(tool)) {
    return {
      allowed: false,
      code: "hard_blocked",
      reason: `Tool "${tool}" is hard-blocked. Prompts are not a security boundary.`,
    };
  }

  if (denylist.has(tool)) {
    return {
      allowed: false,
      code: "denylist",
      reason: `Tool "${tool}" is on the denylist.`,
    };
  }

  if (allowlist && allowlist.length > 0 && !allowlist.includes(tool)) {
    return {
      allowed: false,
      code: "allowlist",
      reason: `Tool "${tool}" is not on the allowlist.`,
    };
  }

  const argumentError = validateArguments(tool, proposal.arguments, policy?.argumentRules?.[tool]);
  if (argumentError) {
    return {
      allowed: false,
      code: "argument_rule",
      reason: argumentError,
    };
  }

  return {
    allowed: true,
    code: "allowed",
    reason: `Tool "${tool}" passed policy checks.`,
  };
}

export function requiresApproval(tool: string, policy: PolicyConfig | undefined): boolean {
  return Boolean(policy?.approvalRequired?.includes(tool));
}
