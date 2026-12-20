import { createId, isoNow } from "./ids.js";
import type { AuditConfig, AuditEvent, AuditEventType, AuditSink } from "./types.js";

export class MemoryAuditSink implements AuditSink {
  readonly events: AuditEvent[] = [];

  write(event: AuditEvent): void {
    this.events.push(event);
  }
}

export function createJsonlSink(writeLine: (line: string) => void | Promise<void>): AuditSink {
  return {
    async write(event: AuditEvent) {
      await writeLine(JSON.stringify(event));
    },
  };
}

export class AuditLog {
  readonly memory = new MemoryAuditSink();
  private readonly sinks: AuditSink[];

  constructor(
    config: AuditConfig | undefined,
    private readonly clock: () => number,
  ) {
    this.sinks = [this.memory];
    if (config?.sink) this.sinks.push(config.sink);
    if (config?.sinks) this.sinks.push(...config.sinks);
  }

  async record(runId: string, type: AuditEventType, payload: Record<string, unknown>): Promise<AuditEvent> {
    const event: AuditEvent = {
      id: createId("evt"),
      ts: isoNow(this.clock),
      runId,
      type,
      payload,
    };
    for (const sink of this.sinks) {
      await sink.write(event);
    }
    return event;
  }

  list(runId?: string): AuditEvent[] {
    if (!runId) return [...this.memory.events];
    return this.memory.events.filter((event) => event.runId === runId);
  }
}
