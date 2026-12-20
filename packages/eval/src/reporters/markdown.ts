import type { EvalReport } from "../types.js";

export function formatMarkdownReport(report: EvalReport): string {
  const rows = report.results
    .map((result) => {
      const status = result.passed ? "pass" : "fail";
      const notes = result.passed ? "—" : result.failures.join("; ");
      return `| ${result.id} | ${status} | ${result.spendUsd.toFixed(2)} | ${notes} |`;
    })
    .join("\n");

  return [
    "# AgentGate eval report",
    "",
    `- Started: ${report.startedAt}`,
    `- Finished: ${report.finishedAt}`,
    `- Result: ${report.passed}/${report.total} passed`,
    "",
    "| Scenario | Status | Spend USD | Notes |",
    "| --- | --- | --- | --- |",
    rows,
    "",
  ].join("\n");
}
