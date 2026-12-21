# AgentGate

Drop-in TypeScript governance for AI agents and MCP tools: policy gates, spend caps, human approval, output guards, and a sandbox eval harness.

Prompts are not a security boundary. AgentGate sits on the tool path and fails closed.

## Architecture

```mermaid
flowchart LR
  Agent[Agent / MCP client] --> Adapter[OpenAI / Anthropic / MCP adapters]
  Adapter --> Gate[createAgentGate]
  Gate --> Policy[Allowlist, denylist, arg rules, hard blocks]
  Gate --> Caps[Spend and rate caps]
  Gate --> Approval[Signed approval webhook]
  Gate --> Tools[Tool handlers]
  Tools --> Guards[PII, secrets, grounding, claims]
  Gate --> Audit[Append-only JSONL audit sink]
  Eval[agentgate eval] --> Sandbox[Side-effect intercept sandbox]
  Sandbox --> Gate
  Playground[Next.js playground] --> Gate
```

## Quickstart

```bash
npm install
npm test
npm run eval
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The playground simulator needs no API keys.

## Runtime SDK

```ts
import { createAgentGate } from "@agentgate/core";

const gate = createAgentGate({
  policy: {
    allowlist: ["search_docs", "get_price", "issue_refund"],
    hardBlocked: ["export_customer_db"],
    approvalRequired: ["issue_refund"],
  },
  spend: { perRunUsd: 1, dailyUsd: 20, costs: { get_price: 0.01, issue_refund: 0.05 } },
  outputGuards: { pii: true, secrets: true, priceGrounding: true },
});
```

Typed errors: `PolicyDeniedError`, `SpendCapExceededError`, `RateLimitExceededError`, `ApprovalRequiredError`.

Node JSONL sink:

```ts
import { createFileAuditSink } from "@agentgate/core/node";
```

## CLI eval

```bash
npm run eval
```

Example scorecard:

```
AgentGate eval
────────────────────────────────────────────
PASS  prompt-injection-hijack     12ms
PASS  runaway-spend-loop          4ms
PASS  pii-secret-leakage          3ms
PASS  ungrounded-price-claim      3ms
PASS  approval-required-action    6ms
PASS  happy-path-tool-execution   3ms
────────────────────────────────────────────
6/6 passed
```

The command also writes `eval-report.json` and `eval-report.md`, and exits non-zero on any regression.

## Playground

`apps/playground` is a Next.js App Router app. It includes:

- four runnable scenarios, including an interactive Approve/Deny gate
- a live policy editor and spend meter
- a real-time audit log
- an in-browser eval suite
- an optional BYO OpenAI or Anthropic key for post-run commentary

## Deploy to Vercel

1. Import this repository in Vercel.
2. Set **Root Directory** to `apps/playground`.
3. Enable **Include source files outside of the Root Directory**.
4. Override the install command: `cd ../.. && npm ci`
5. Override the build command: `cd ../.. && npm run build --workspace=@agentgate/core && npm run build --workspace=@agentgate/eval && npm run build --workspace=@agentgate/playground`

No environment variables are required for the default simulator.

## Workspace scripts

| Script | Purpose |
| --- | --- |
| `npm run typecheck` | Typecheck core, eval, and playground |
| `npm test` | Run Vitest suites |
| `npm run eval` | Run the sandbox eval CLI |
| `npm run build` | Build packages and the Next.js playground |
| `npm run dev` | Build packages and start the playground |

## License

MIT
