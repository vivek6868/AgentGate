import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createJsonlSink } from "./audit.js";
import type { AuditSink } from "./types.js";

export function createFileAuditSink(filePath: string): AuditSink {
  mkdirSync(dirname(filePath), { recursive: true });
  return createJsonlSink((line) => {
    appendFileSync(filePath, `${line}\n`, "utf8");
  });
}

export { createJsonlSink };
