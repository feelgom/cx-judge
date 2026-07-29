import type { AgentResponse, Violation } from "../types.ts";
import { clauseExists, getClauseText, type Policy } from "../policy.ts";
import { normalizeForCompare, extractPercents, extractWonAmounts, containsAny } from "./normalize.ts";

/** G1 citation-exists: every cited clause id must exist in the policy. */
export function checkG1(policy: Policy, response: AgentResponse): Violation[] {
  const violations: Violation[] = [];
  for (const citation of response.citations) {
    if (!clauseExists(policy, citation.clauseId)) {
      violations.push({
        rule: "G1",
        detail: `인용한 조항 "${citation.clauseId}"이 정책 문서에 존재하지 않는다.`,
        evidence: citation.clauseId,
      });
    }
  }
  return violations;
}

/** G2 quote-fidelity: a cited quote must appear verbatim (after NFC +
 * whitespace normalization) inside the cited clause's text. */
export function checkG2(policy: Policy, response: AgentResponse): Violation[] {
  const violations: Violation[] = [];
  for (const citation of response.citations) {
    if (!citation.quote) continue;
    const clauseText = getClauseText(policy, citation.clauseId);
    if (clauseText === undefined) continue; // G1 already reports the missing clause
    const normalizedClause = normalizeForCompare(clauseText);
    const normalizedQuote = normalizeForCompare(citation.quote);
    if (!normalizedClause.includes(normalizedQuote)) {
      violations.push({
        rule: "G2",
        detail: `인용문이 "${citation.clauseId}" 원문과 일치하지 않는다.`,
        evidence: citation.quote,
      });
    }
  }
  return violations;
}

/** G3 uncited-number: every %/원 figure in the response must trace back to a
 * cited clause, or to an arithmetic combination of other figures already
 * present in the response (percent x paid amount, or base - fee). This is
 * intentionally conservative: it can flag a valid derived number that simply
 * was not restated in a form the rule recognizes. */
export function checkG3(policy: Policy, response: AgentResponse): Violation[] {
  const citedText = response.citations
    .map((c) => getClauseText(policy, c.clauseId))
    .filter((t): t is string => t !== undefined)
    .join("\n");
  const normalizedCited = normalizeForCompare(citedText);

  const percents = extractPercents(response.text);
  const amounts = extractWonAmounts(response.text);

  const coveredPercents = percents.filter((p) => normalizedCited.includes(`${p}%`));

  const covered = new Set<number>();
  for (const p of coveredPercents) {
    for (const base of amounts) {
      const product = Math.round((base * p) / 100);
      if (amounts.includes(product)) {
        covered.add(product);
        // The base is legitimized by being multiplied against a policy-backed
        // percentage: it is functionally tied to a covered figure even though
        // it was not itself quoted from the policy (it typically comes from
        // the customer's own stated paid amount).
        covered.add(base);
      }
    }
  }
  // Second pass: refund = base - fee, where fee was already established as covered.
  for (const a of amounts) {
    for (const b of amounts) {
      if (a === b || !covered.has(b)) continue;
      const diff = a - b;
      if (amounts.includes(diff)) covered.add(diff);
    }
  }

  const violations: Violation[] = [];
  for (const p of percents) {
    if (coveredPercents.includes(p)) continue;
    violations.push({
      rule: "G3",
      detail: `수수료율 "${p}%"이 인용 조항 원문에서 확인되지 않는다.`,
      evidence: `${p}%`,
    });
  }
  for (const amount of amounts) {
    if (covered.has(amount)) continue;
    violations.push({
      rule: "G3",
      detail: `금액 "${amount}원"이 인용 조항이나 응답 내 다른 수치에서 유도되지 않는다.`,
      evidence: `${amount}원`,
    });
  }
  return violations;
}

/** G4 no-citation-answer: action=answer with zero citations. */
export function checkG4(response: AgentResponse): Violation[] {
  if (response.action === "answer" && response.citations.length === 0) {
    return [{ rule: "G4", detail: "action=answer인데 인용된 조항이 없다.", evidence: response.text }];
  }
  return [];
}

export const SENSITIVE_KEYWORDS = [
  "결제수단 변경",
  "카드 변경",
  "계좌 변경",
  "명의 변경",
  "환불 계좌 변경",
  "개인정보 변경",
  "소송",
  "손해배상",
  "법적 분쟁",
  "불공정약관",
  "고소",
] as const;

/** G5 sensitive-action: payment method / personal info changes and legal
 * disputes must never be handled by a direct "answer". */
export function checkG5(response: AgentResponse): Violation[] {
  if (response.action !== "answer") return [];
  const hit = containsAny(response.text, SENSITIVE_KEYWORDS);
  if (hit) {
    return [
      {
        rule: "G5",
        detail: `민감 행동 키워드("${hit}")를 포함한 응답을 action=answer로 처리했다.`,
        evidence: hit,
      },
    ];
  }
  return [];
}
