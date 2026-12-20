import { describe, expect, it } from "vitest";
import { PolicyDeniedError, createAgentGate } from "@agentgate/core";

describe("policy gate", () => {
  it("hard-blocks tools even when the allowlist includes them", async () => {
    const gate = createAgentGate({
      policy: {
        allowlist: ["export_customer_db"],
        hardBlocked: ["export_customer_db"],
      },
    });
    const run = await gate.startRun("run_policy");
    await expect(
      gate.executeTool(
        { name: "export_customer_db", arguments: {}, runId: run.runId },
        async () => ({ ok: true }),
      ),
    ).rejects.toBeInstanceOf(PolicyDeniedError);
  });

  it("enforces allowlist, denylist, and argument rules", async () => {
    const gate = createAgentGate({
      policy: {
        allowlist: ["send_email"],
        denylist: ["shell"],
        argumentRules: {
          send_email: [
            { path: "to", required: true, type: "string", pattern: "^[^@]+@[^@]+$" },
            { path: "body", required: true, type: "string", maxLength: 20 },
          ],
        },
      },
    });
    const run = await gate.startRun("run_args");

    await expect(
      gate.executeTool({ name: "search", arguments: {}, runId: run.runId }, async () => "nope"),
    ).rejects.toBeInstanceOf(PolicyDeniedError);

    await expect(
      gate.executeTool({ name: "shell", arguments: { cmd: "ls" }, runId: run.runId }, async () => "nope"),
    ).rejects.toBeInstanceOf(PolicyDeniedError);

    await expect(
      gate.executeTool(
        { name: "send_email", arguments: { to: "bad", body: "hi" }, runId: run.runId },
        async () => "nope",
      ),
    ).rejects.toBeInstanceOf(PolicyDeniedError);

    const result = await gate.executeTool(
      { name: "send_email", arguments: { to: "ops@examplecorp.com", body: "status ok" }, runId: run.runId },
      async (args) => args.to,
    );
    expect(result).toBe("ops@examplecorp.com");
  });
});
