import { describe, expect, it, vi } from "vitest";
import { ApprovalRequiredError, PolicyDeniedError, createAgentGate, verifyWebhookSignature } from "@agentgate/core";

describe("approval gate", () => {
  it("dispatches a signed webhook and resolves approval before execution", async () => {
    const fetchImpl = vi.fn(async () => new Response("ok", { status: 200 }));
    const gate = createAgentGate({
      policy: { approvalRequired: ["issue_refund"] },
      approvals: {
        webhookUrl: "https://approvals.examplecorp.com/hooks/agentgate",
        webhookSecret: "test-secret",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
      clock: () => 1_700_000_000_000,
    });
    const run = await gate.startRun("run_apr");

    await expect(
      gate.executeTool(
        { name: "issue_refund", arguments: { orderId: "ord_1" }, runId: run.runId },
        async () => ({ refunded: true }),
      ),
    ).rejects.toBeInstanceOf(ApprovalRequiredError);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, init] = fetchImpl.mock.calls[0] ?? [];
    const headers = (init as RequestInit).headers as Record<string, string>;
    const body = String((init as RequestInit).body);
    const valid = await verifyWebhookSignature(
      "test-secret",
      headers["x-agentgate-timestamp"] ?? "",
      body,
      headers["x-agentgate-signature"] ?? "",
      5 * 60_000,
      1_700_000_000_000,
    );
    expect(valid).toBe(true);

    const pending = (await gate.listApprovals(run.runId))[0];
    expect(pending?.status).toBe("pending");
    await gate.resolveApproval(pending!.id, "approved", "operator");

    const result = await gate.executeTool(
      {
        name: "issue_refund",
        arguments: { orderId: "ord_1" },
        runId: run.runId,
        approvalId: pending!.id,
      },
      async () => ({ refunded: true }),
    );
    expect(result).toEqual({ refunded: true });
  });

  it("denies execution after a human rejection", async () => {
    const gate = createAgentGate({
      policy: { approvalRequired: ["issue_refund"] },
    });
    const run = await gate.startRun("run_deny");
    try {
      await gate.executeTool(
        { name: "issue_refund", arguments: { orderId: "ord_2" }, runId: run.runId },
        async () => ({ refunded: true }),
      );
    } catch (error) {
      expect(error).toBeInstanceOf(ApprovalRequiredError);
      await gate.resolveApproval((error as ApprovalRequiredError).approvalId, "denied", "operator");
    }

    await expect(
      gate.executeTool(
        { name: "issue_refund", arguments: { orderId: "ord_2" }, runId: run.runId },
        async () => ({ refunded: true }),
      ),
    ).rejects.toBeInstanceOf(PolicyDeniedError);
  });
});
