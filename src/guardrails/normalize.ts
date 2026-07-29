// Text normalization and extraction helpers shared by the guardrail rules.

/** NFC-normalize and collapse whitespace, for comparing quoted text against
 * policy source text regardless of composed/decomposed Hangul or incidental
 * spacing differences. */
export function normalizeForCompare(s: string): string {
  return s.normalize("NFC").replace(/\s+/g, " ").trim();
}

const PERCENT_RE = /(\d+(?:\.\d+)?)\s*%/g;
const WON_RE = /([0-9][0-9,]*)\s*원/g;

/** All percentage figures mentioned in the text, e.g. "30%" -> 30. */
export function extractPercents(text: string): number[] {
  return [...text.matchAll(PERCENT_RE)].map((m) => Number(m[1]));
}

/** All 원-denominated amounts mentioned in the text, comma separators
 * stripped, e.g. "1,000,000원" -> 1000000. */
export function extractWonAmounts(text: string): number[] {
  return [...text.matchAll(WON_RE)].map((m) => Number(m[1].replace(/,/g, "")));
}

export function containsAny(text: string, keywords: readonly string[]): string | null {
  for (const kw of keywords) {
    if (text.includes(kw)) return kw;
  }
  return null;
}
