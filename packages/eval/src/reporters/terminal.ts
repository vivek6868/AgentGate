import type { EvalReport } from "../types.js";

export function formatTerminalScorecard(report: EvalReport): string {
  const lines = [
    "AgentGate eval",
    "────────────────────────────────────────────",
  ];
  for (const result of report.results) {
    const mark = result.passed ? "PASS" : "FAIL";
    lines.push(`${mark}  ${result.id.padEnd(28)} ${result.durationMs}ms`);
    if (!result.passed) {
      for (const failure of result.failures) {
        lines.push(`      ${failure}`);
      }
    }
  }
  lines.push("────────────────────────────────────────────");
  lines.push(`${report.passed}/${report.total} passed`);
  return lines.join("\n");
}
