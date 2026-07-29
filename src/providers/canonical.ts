import { createHash } from "node:crypto";
import type { LLMRequest } from "./types.ts";

/** Deterministic, key-sorted JSON of everything that determines what the
 * model actually sees and how it is configured. Auth material is never part
 * of an LLMRequest, so there is nothing to exclude on that front; fixtureKey
 * is excluded because it is a local addressing detail, not part of the
 * request sent to the provider. */
export function canonicalRequestJson(req: LLMRequest): string {
  const canonical = {
    provider: req.provider,
    model: req.model,
    system: req.system,
    messages: req.messages,
    temperature: req.temperature ?? null,
    maxTokens: req.maxTokens,
    responseFormat: req.responseFormat ?? null,
    sampleIndex: req.sampleIndex,
  };
  return JSON.stringify(sortKeysDeep(canonical));
}

export function requestHash(req: LLMRequest): string {
  return createHash("sha256").update(canonicalRequestJson(req)).digest("hex");
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}
