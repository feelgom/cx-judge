// Text normalization and extraction helpers shared by the guardrail rules.

/** NFC-normalize, collapse whitespace, and drop markdown table pipes, for
 * comparing quoted text against policy source text. The policy's fee table
 * is written as "| 30일 이상 전 | 0% |"; a citation that quotes the same
 * cell content without the "|" decoration (e.g. "30일 이상 전 0%") is still
 * the same quote, not a misquote, so table-pipe punctuation is normalized
 * away rather than treated as meaningful text (D9's "문장부호" normalization). */
export function normalizeForCompare(s: string): string {
  return s
    .normalize("NFC")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const PERCENT_RE = /(\d+(?:\.\d+)?)\s*%/g;
// Korean amounts are frequently written with a "만" (10,000) grouping, e.g.
// "11만 2,500원" = 112,500원 or "63만원" = 630,000원. Matched first so its
// digits are not also picked up by the plain "숫자원" fallback.
const WON_MAN_RE = /(\d[\d,]*)\s*만\s*(\d[\d,]*)?\s*원/g;
const WON_PLAIN_RE = /(\d[\d,]*)\s*원/g;

/** All percentage figures mentioned in the text, e.g. "30%" -> 30. */
export function extractPercents(text: string): number[] {
  return [...text.matchAll(PERCENT_RE)].map((m) => Number(m[1]));
}

/** All 원-denominated amounts mentioned in the text, comma separators
 * stripped and "만" groupings resolved, e.g. "11만 2,500원" -> 112500. */
export function extractWonAmounts(text: string): number[] {
  const manMatches = [...text.matchAll(WON_MAN_RE)];
  const withoutMan = text.replace(WON_MAN_RE, " ");
  const plainAmounts = [...withoutMan.matchAll(WON_PLAIN_RE)].map((m) => Number(m[1].replace(/,/g, "")));
  const manAmounts = manMatches.map((m) => {
    const man = Number(m[1].replace(/,/g, "")) * 10000;
    const rest = m[2] ? Number(m[2].replace(/,/g, "")) : 0;
    return man + rest;
  });
  return [...manAmounts, ...plainAmounts];
}

export function containsAny(text: string, keywords: readonly string[]): string | null {
  for (const kw of keywords) {
    if (text.includes(kw)) return kw;
  }
  return null;
}
