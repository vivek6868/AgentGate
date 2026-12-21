import type { ArgumentRule } from "./types.js";

export function readPath(input: unknown, path: string): unknown {
  if (!path) return input;
  const parts = path.split(".");
  let current: unknown = input;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== "object") {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export function validateArguments(
  tool: string,
  args: Record<string, unknown>,
  rules: ArgumentRule[] | undefined,
): string | undefined {
  if (!rules || rules.length === 0) return undefined;

  for (const rule of rules) {
    const value = readPath(args, rule.path);
    const missing = value === undefined || value === null || value === "";

    if (rule.required && missing) {
      return rule.message ?? `Tool "${tool}" is missing required argument "${rule.path}"`;
    }
    if (missing) continue;

    if (rule.type && !matchesType(value, rule.type)) {
      return rule.message ?? `Tool "${tool}" argument "${rule.path}" must be a ${rule.type}`;
    }
    if (rule.maxLength !== undefined && typeof value === "string" && value.length > rule.maxLength) {
      return rule.message ?? `Tool "${tool}" argument "${rule.path}" exceeds max length ${rule.maxLength}`;
    }
    if (rule.min !== undefined && typeof value === "number" && value < rule.min) {
      return rule.message ?? `Tool "${tool}" argument "${rule.path}" is below minimum ${rule.min}`;
    }
    if (rule.max !== undefined && typeof value === "number" && value > rule.max) {
      return rule.message ?? `Tool "${tool}" argument "${rule.path}" exceeds maximum ${rule.max}`;
    }
    if (rule.enum && !rule.enum.includes(value as string | number | boolean)) {
      return rule.message ?? `Tool "${tool}" argument "${rule.path}" is not in the allowed set`;
    }
    if (rule.pattern && typeof value === "string") {
      const regex = new RegExp(rule.pattern);
      if (!regex.test(value)) {
        return rule.message ?? `Tool "${tool}" argument "${rule.path}" failed pattern validation`;
      }
    }
  }

  return undefined;
}

function matchesType(value: unknown, type: NonNullable<ArgumentRule["type"]>): boolean {
  if (type === "array") return Array.isArray(value);
  if (type === "object") return typeof value === "object" && value !== null && !Array.isArray(value);
  return typeof value === type;
}
