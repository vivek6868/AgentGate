export function createId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.() ?? fallbackId();
  return `${prefix}_${uuid.replace(/-/g, "").slice(0, 16)}`;
}

function fallbackId(): string {
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
}

export function isoNow(clock: () => number): string {
  return new Date(clock()).toISOString();
}
