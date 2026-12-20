import type { AgentGate } from "../gate.js";
import type { OpenAIToolCall, OpenAIToolDefinition, ToolHandler } from "../types.js";

export interface OpenAIAdapter {
  wrapTools(tools: OpenAIToolDefinition[], runId: string): OpenAIToolDefinition[];
  executeToolCall(call: OpenAIToolCall, handlers: Record<string, ToolHandler>, runId: string): Promise<unknown>;
}

export function createOpenAIAdapter(gate: AgentGate): OpenAIAdapter {
  return {
    wrapTools(tools, runId) {
      return tools.map((tool) => {
        if (!tool.execute) return tool;
        const execute = tool.execute;
        return {
          ...tool,
          execute: (args: Record<string, unknown>) =>
            gate.executeTool(
              {
                name: tool.function.name,
                arguments: args,
                runId,
                source: "openai",
              },
              execute,
            ),
        };
      });
    },

    async executeToolCall(call, handlers, runId) {
      const handler = handlers[call.function.name];
      if (!handler) {
        throw new Error(`No handler registered for OpenAI tool "${call.function.name}"`);
      }
      const parsed = parseArguments(call.function.arguments);
      return gate.executeTool(
        {
          id: call.id,
          name: call.function.name,
          arguments: parsed,
          runId,
          source: "openai",
        },
        handler,
      );
    },
  };
}

function parseArguments(raw: string): Record<string, unknown> {
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("OpenAI tool arguments must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}
