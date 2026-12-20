#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { formatJsonReport } from "./reporters/json.js";
import { formatMarkdownReport } from "./reporters/markdown.js";
import { formatTerminalScorecard } from "./reporters/terminal.js";
import { runEvalSuite } from "./runner.js";

interface CliOptions {
  jsonPath?: string;
  markdownPath?: string;
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === "help" || command === "--help") {
    printHelp();
    return 0;
  }
  if (command !== "eval") {
    console.error(`Unknown command "${command}"`);
    printHelp();
    return 1;
  }

  const options = parseOptions(rest);
  const report = await runEvalSuite();
  process.stdout.write(`${formatTerminalScorecard(report)}\n`);

  if (options.jsonPath) {
    writeFileSync(options.jsonPath, formatJsonReport(report), "utf8");
  }
  if (options.markdownPath) {
    writeFileSync(options.markdownPath, formatMarkdownReport(report), "utf8");
  }

  return report.failed === 0 ? 0 : 1;
}

function parseOptions(args: string[]): CliOptions {
  const options: CliOptions = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--json") {
      options.jsonPath = args[i + 1] ?? "eval-report.json";
      i += 1;
    } else if (arg === "--markdown") {
      options.markdownPath = args[i + 1] ?? "eval-report.md";
      i += 1;
    }
  }
  return options;
}

function printHelp(): void {
  process.stdout.write(`Usage: agentgate eval [--json path] [--markdown path]\n`);
}

const exitCode = await main(process.argv.slice(2));
process.exit(exitCode);
