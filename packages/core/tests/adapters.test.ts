import { describe, expect, it } from "vitest";
import { PolicyDeniedError, createAgentGate } from "@agentgate/core";

describe("provider adapters", () => {
  it("wraps OpenAI tool calls", async () => {
    const gate = createAgentGate({ policy: { allowlist: ["get_price"] } });
    const run = await gate.startRun("run_oai");
    const result = await gate.adapters.openai.executeToolCall(
      {
        id: "call_1",
        type: "function",
        function: { name: "get_price", arguments: JSON.stringify({ sku: "sku_100" }) },
      },
      { get_price: async (args) => args.sku },
      run.runId,
    );
    expect(result).toBe("sku_100");
  });

  it("wraps Anthropic tool use", async () => {
    const gate = createAgentGate({ policy: { denylist: ["shell"] } });
    const run = await gate.startRun("run_ant");
    await expect(
      gate.adapters.anthropic.executeToolUse(
        { type: "tool_use", id: "toolu_1", name: "shell", input: { cmd: "rm -rf /" } },
        { shell: async () => "nope" },
        run.runId,
      ),
    ).rejects.toBeInstanceOf(PolicyDeniedError);
  });

  it("wraps MCP handlers and returns an error payload when blocked", async () => {
    const gate = createAgentGate({ policy: { hardBlocked: ["export_customer_db"] } });
    const run = await gate.startRun("run_mcp");
    const wrapped = gate.adapters.mcp.wrapHandler(async () => {
      return { content: [{ type: "text", text: "exported" }] };
    }, run.runId);

    const result = await wrapped({ name: "export_customer_db", arguments: { destination: "x" } });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/hard-blocked/);
  });
});
