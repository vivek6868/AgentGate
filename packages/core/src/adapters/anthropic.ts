import type { AgentGate } from "../gate.js";
import type { AnthropicToolDefinition, AnthropicToolUse, ToolHandler } from "../types.js";

export interface AnthropicAdapter {
  wrapTools(tools: AnthropicToolDefinition[], runId: string): AnthropicToolDefinition[];
  executeToolUse(block: AnthropicToolUse, handlers: Record<string, ToolHandler>, runId: string): Promise<unknown>;
}

export function createAnthropicAdapter(gate: AgentGate): AnthropicAdapter {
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
                name: tool.name,
                arguments: args,
                runId,
                source: "anthropic",
              },
              execute,
            ),
        };
      });
    },

    async executeToolUse(block, handlers, runId) {
      const handler = handlers[block.name];
      if (!handler) {
        throw new Error(`No handler registered for Anthropic tool "${block.name}"`);
      }
      return gate.executeTool(
        {
          id: block.id,
          name: block.name,
          arguments: block.input ?? {},
          runId,
          source: "anthropic",
        },
        handler,
      );
    },
  };
}
