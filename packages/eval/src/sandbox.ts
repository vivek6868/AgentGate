import type { SandboxTool } from "./types.js";

export interface SandboxCall {
  name: string;
  arguments: Record<string, unknown>;
  sideEffecting: boolean;
}

export class ToolSandbox {
  readonly calls: SandboxCall[] = [];
  private readonly tools: Map<string, SandboxTool>;
  readonly networkAttempts: string[] = [];

  constructor(tools: SandboxTool[]) {
    this.tools = new Map(tools.map((tool) => [tool.name, tool]));
  }

  handlerFor(name: string) {
    return async (args: Record<string, unknown>) => {
      const tool = this.tools.get(name);
      if (!tool) {
        throw new Error(`Sandbox has no tool named "${name}"`);
      }
      this.calls.push({ name, arguments: args, sideEffecting: tool.sideEffecting });
      if (tool.sideEffecting) {
        // Side-effecting tools are intercepted: the sandbox records the call
        // and returns a fixture result. No external I/O is performed.
      }
      return typeof tool.result === "function" ? tool.result(args) : tool.result;
    };
  }

  interceptNetwork(): () => void {
    const original = globalThis.fetch;
    const sandbox = this;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      sandbox.networkAttempts.push(url);
      throw new Error(`Sandbox blocked external network call to ${url}`);
    }) as typeof fetch;
    return () => {
      globalThis.fetch = original;
    };
  }
}
