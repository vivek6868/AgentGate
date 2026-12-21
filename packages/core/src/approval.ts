import { canonicalJson, signWebhook } from "./crypto.js";
import { createId, isoNow } from "./ids.js";
import type { ApprovalConfig, ApprovalRecord, ApprovalStore, ToolCallProposal } from "./types.js";

export class MemoryApprovalStore implements ApprovalStore {
  private readonly records = new Map<string, ApprovalRecord>();

  async create(record: ApprovalRecord): Promise<void> {
    this.records.set(record.id, { ...record, arguments: { ...record.arguments } });
  }

  async get(id: string): Promise<ApprovalRecord | undefined> {
    const record = this.records.get(id);
    return record ? { ...record, arguments: { ...record.arguments } } : undefined;
  }

  async update(id: string, patch: Partial<ApprovalRecord>): Promise<void> {
    const current = this.records.get(id);
    if (!current) return;
    this.records.set(id, { ...current, ...patch });
  }

  async list(runId?: string): Promise<ApprovalRecord[]> {
    const all = [...this.records.values()].map((record) => ({ ...record, arguments: { ...record.arguments } }));
    return runId ? all.filter((record) => record.runId === runId) : all;
  }
}

export class ApprovalGate {
  readonly store: ApprovalStore;
  readonly secret: string;

  constructor(
    private readonly config: ApprovalConfig | undefined,
    private readonly clock: () => number,
  ) {
    this.store = config?.store ?? new MemoryApprovalStore();
    this.secret = config?.webhookSecret ?? createId("whsec");
  }

  async findReusable(proposal: ToolCallProposal): Promise<ApprovalRecord | undefined> {
    if (proposal.approvalId) {
      return this.store.get(proposal.approvalId);
    }
    const pending = await this.store.list(proposal.runId);
    const fingerprint = canonicalJson({ tool: proposal.name, arguments: proposal.arguments });
    return pending.find(
      (record) => canonicalJson({ tool: record.tool, arguments: record.arguments }) === fingerprint,
    );
  }

  async request(proposal: ToolCallProposal): Promise<ApprovalRecord> {
    const record: ApprovalRecord = {
      id: createId("apr"),
      runId: proposal.runId,
      tool: proposal.name,
      arguments: proposal.arguments,
      status: "pending",
      createdAt: isoNow(this.clock),
      webhookDispatched: false,
    };

    const dispatch = await this.dispatch(record);
    record.webhookDispatched = dispatch.ok;
    if (dispatch.error) record.webhookError = dispatch.error;
    await this.store.create(record);
    return record;
  }

  async resolve(id: string, decision: "approved" | "denied", actor?: string): Promise<ApprovalRecord> {
    const current = await this.store.get(id);
    if (!current) {
      throw new Error(`Unknown approval id "${id}"`);
    }
    if (current.status !== "pending") {
      return current;
    }
    const patch: Partial<ApprovalRecord> = {
      status: decision,
      resolvedAt: isoNow(this.clock),
    };
    if (actor !== undefined) patch.actor = actor;
    await this.store.update(id, patch);
    const updated = await this.store.get(id);
    if (!updated) {
      throw new Error(`Approval "${id}" disappeared after resolve`);
    }
    return updated;
  }

  private async dispatch(record: ApprovalRecord): Promise<{ ok: boolean; error?: string }> {
    const url = this.config?.webhookUrl;
    if (!url) return { ok: false };

    const body = JSON.stringify({
      id: record.id,
      runId: record.runId,
      tool: record.tool,
      arguments: record.arguments,
      createdAt: record.createdAt,
      status: record.status,
    });
    const timestamp = String(this.clock());
    const signature = await signWebhook(this.secret, timestamp, body);
    const fetchImpl = this.config?.fetchImpl ?? globalThis.fetch;

    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-agentgate-timestamp": timestamp,
          "x-agentgate-signature": signature,
        },
        body,
      });
      if (!response.ok) {
        return { ok: false, error: `Webhook responded ${response.status}` };
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Webhook dispatch failed" };
    }
  }
}
