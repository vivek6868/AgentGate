import { describe, expect, it } from "vitest";
import { createAgentGate, createJsonlSink, runOutputGuards } from "@agentgate/core";

describe("jsonl sink and knowledge boundary", () => {
  it("writes append-only JSONL events", async () => {
    const lines: string[] = [];
    const gate = createAgentGate({
      audit: { sink: createJsonlSink((line) => lines.push(line)) },
    });
    const run = await gate.startRun("run_jsonl");
    await gate.executeTool({ name: "ping", arguments: {}, runId: run.runId }, async () => "pong");
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(lines.every((line) => JSON.parse(line).runId === "run_jsonl")).toBe(true);
  });

  it("flags knowledge-boundary topics", () => {
    const result = runOutputGuards(
      { runId: "run_kb", text: "The unreleased roadmap ships in March." },
      { knowledgeBoundary: { forbiddenTopics: ["unreleased roadmap"] } },
    );
    expect(result.ok).toBe(false);
    expect(result.findings[0]?.guard).toBe("knowledge_boundary");
  });
});
