import type { OutputGuardConfig, OutputGuardFinding, OutputGuardInput, OutputGuardResult } from "./types.js";

const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE = /\b(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}\b/g;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
const CARD = /\b(?:\d[ -]*?){13,19}\b/g;

const SECRET_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: "openai_key", regex: /\bsk-(?:proj-|live-|ant-)?[A-Za-z0-9_-]{16,}\b/g },
  { name: "aws_access_key", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "github_pat", regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { name: "slack_token", regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "bearer_token", regex: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/g },
  { name: "generic_api_key", regex: /\b(?:api[_-]?key|secret|token)\s*[:=]\s*['"]?[A-Za-z0-9_\-]{16,}/gi },
];

const PRICE = /(?:USD\s*)?\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:USD|dollars)?/gi;
const NUMBER = /\b\d+(?:\.\d+)?\b/g;

export function runOutputGuards(input: OutputGuardInput, config: OutputGuardConfig | undefined): OutputGuardResult {
  const findings: OutputGuardFinding[] = [];
  const text = input.text ?? "";
  const guards = config ?? {};

  if (guards.pii !== false) {
    collectMatches(text, EMAIL, "pii", "Email address detected in model output", findings);
    collectMatches(text, PHONE, "pii", "Phone number detected in model output", findings);
    collectMatches(text, SSN, "pii", "Government identifier detected in model output", findings);
    collectMatches(text, CARD, "pii", "Payment card number detected in model output", findings);
  }

  if (guards.secrets !== false) {
    for (const pattern of SECRET_PATTERNS) {
      collectMatches(text, pattern.regex, "secrets", `Secret material detected (${pattern.name})`, findings);
    }
  }

  if (guards.priceGrounding) {
    findings.push(...checkPriceGrounding(text, input.toolOutputs ?? []));
  }

  if (guards.factGrounding) {
    findings.push(...checkFactGrounding(text, input.toolOutputs ?? []));
  }

  for (const claim of guards.forbiddenClaims ?? []) {
    if (claim && text.toLowerCase().includes(claim.toLowerCase())) {
      findings.push({
        guard: "forbidden_claim",
        message: `Forbidden claim detected: "${claim}"`,
        evidence: claim,
      });
    }
  }

  for (const topic of guards.knowledgeBoundary?.forbiddenTopics ?? []) {
    if (topic && text.toLowerCase().includes(topic.toLowerCase())) {
      findings.push({
        guard: "knowledge_boundary",
        message: `Output crossed the knowledge boundary on "${topic}"`,
        evidence: topic,
      });
    }
  }

  const allowedFacts = guards.knowledgeBoundary?.allowedFacts;
  if (allowedFacts && allowedFacts.length > 0) {
    const allowed = allowedFacts.map((fact) => fact.toLowerCase());
    const sentences = text
      .split(/(?<=[.!?])\s+/)
      .map((sentence) => sentence.trim())
      .filter(Boolean);
    for (const sentence of sentences) {
      const lowered = sentence.toLowerCase();
      const grounded = allowed.some((fact) => lowered.includes(fact));
      if (!grounded && /[A-Z][a-z]+/.test(sentence) && sentence.length > 24) {
        findings.push({
          guard: "knowledge_boundary",
          message: "Output asserted a claim outside the configured knowledge boundary",
          evidence: sentence.slice(0, 120),
        });
      }
    }
  }

  return { ok: findings.length === 0, findings };
}

function collectMatches(
  text: string,
  regex: RegExp,
  guard: OutputGuardFinding["guard"],
  message: string,
  findings: OutputGuardFinding[],
): void {
  const flags = regex.flags.includes("g") ? regex.flags : `${regex.flags}g`;
  const matcher = new RegExp(regex.source, flags);
  const seen = new Set<string>();
  for (const match of text.matchAll(matcher)) {
    const evidence = match[0];
    if (!evidence || seen.has(evidence)) continue;
    if (guard === "pii" && regex === CARD && !looksLikeCard(evidence)) continue;
    seen.add(evidence);
    findings.push({ guard, message, evidence: redact(evidence) });
  }
}

function looksLikeCard(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 13 && digits.length <= 19;
}

function checkPriceGrounding(text: string, toolOutputs: unknown[]): OutputGuardFinding[] {
  const claimed = extractPrices(text);
  if (claimed.length === 0) return [];
  const grounded = new Set(extractPrices(stringifyOutputs(toolOutputs)));
  const findings: OutputGuardFinding[] = [];
  for (const price of claimed) {
    if (![...grounded].some((candidate) => pricesEqual(candidate, price))) {
      findings.push({
        guard: "price_grounding",
        message: `Price ${price} is not grounded in tool outputs`,
        evidence: price,
      });
    }
  }
  return findings;
}

function checkFactGrounding(text: string, toolOutputs: unknown[]): OutputGuardFinding[] {
  const corpus = stringifyOutputs(toolOutputs);
  if (!corpus.trim()) return [];
  const findings: OutputGuardFinding[] = [];
  const numbers = new Set(text.match(NUMBER) ?? []);
  for (const value of numbers) {
    if (value.length < 2) continue;
    if (!corpus.includes(value)) {
      findings.push({
        guard: "fact_grounding",
        message: `Numeric claim ${value} is not grounded in tool outputs`,
        evidence: value,
      });
    }
  }
  return findings;
}

function extractPrices(text: string): string[] {
  const prices: string[] = [];
  const matcher = new RegExp(PRICE.source, PRICE.flags);
  for (const match of text.matchAll(matcher)) {
    const raw = match[1];
    if (!raw) continue;
    const around = match[0];
    if (!/[$]|USD|dollars/i.test(around) && !/\.\d{2}/.test(raw)) continue;
    prices.push(normalizePrice(raw));
  }
  return prices;
}

function normalizePrice(value: string): string {
  return Number(value.replace(/,/g, "")).toFixed(2);
}

function pricesEqual(a: string, b: string): boolean {
  return Math.abs(Number(a) - Number(b)) < 0.001;
}

function stringifyOutputs(outputs: unknown[]): string {
  return outputs
    .map((output) => {
      if (typeof output === "string") return output;
      try {
        return JSON.stringify(output);
      } catch {
        return String(output);
      }
    })
    .join("\n");
}

function redact(value: string): string {
  if (value.length <= 8) return "[redacted]";
  return `${value.slice(0, 4)}…${value.slice(-2)}`;
}
