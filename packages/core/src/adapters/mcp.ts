import type { AgentGate } from "../gate.js";
import type { McpToolRequest, McpToolResult, ToolHandler } from "../types.js";

export type McpToolHandler = (request: McpToolRequest) => Promise<McpToolResult> | McpToolResult;

export interface McpAdapter {
  wrapHandler(handler: McpToolHandler, runId: string): McpToolHandler;
  wrapNamedHandlers(handlers: Record<string, ToolHandler>, runId: string): Record<string, ToolHandler>;
}

export function createMcpAdapter(gate: AgentGate): McpAdapter {
  return {
    wrapHandler(handler, runId) {
      return async (request) => {
        try {
          const result = await gate.executeTool(
            {
              name: request.name,
              arguments: request.arguments ?? {},
              runId,
              source: "mcp",
            },
            async (args) => handler({ name: request.name, arguments: args }),
          );
          return result;
        } catch (error) {
          return {
            isError: true,
            content: [{ type: "text", text: error instanceof Error ? error.message : "MCP tool blocked" }],
          };
        }
      };
    },

    wrapNamedHandlers(handlers, runId) {
      const wrapped: Record<string, ToolHandler> = {};
      for (const [name, handler] of Object.entries(handlers)) {
        wrapped[name] = (args) =>
          gate.executeTool(
            {
              name,
              arguments: args,
              runId,
              source: "mcp",
            },
            handler,
          );
      }
      return wrapped;
    },
  };
}
