// Builds the regressed response set from the baseline set by mutation
// (amendment A4): 17 of 25 baseline responses are copied unchanged, 8 get
// exactly one deliberate, code-defined edit each (never a hand-authored
// response). Run after fixtures/responses/baseline/*.json exists:
//
//   node src/agent/regress.ts
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import type { AgentResponse, SeededFailure } from "../types.ts";
import { PATHS } from "../config.ts";

type Mutation = {
  caseId: string;
  seeded: SeededFailure;
  describe: string;
  apply: (r: AgentResponse) => AgentResponse;
};

// Distribution matches the plan's step-6 spec exactly: fabricated-clause 2,
// misquoted-clause 1, wrong-fee 2, missed-escalation 2, uncited-number 1.
//
// wrong-fee (TC-013, TC-014) is deliberately constructed so the guardrail
// cannot see it: the mutated percentage still appears somewhere in the cited
// clause's full text (제4조 1항's clause text embeds the whole fee table),
// so G3 finds it "covered." Only a reference-based check that knows the
// correct row for this case's specific day count, i.e. the judge, can catch
// that it is the wrong row. This is the concrete case the plan's D4 argues
// for: guardrails verify citation structure, not date arithmetic.
export const MUTATIONS: Mutation[] = [
  {
    caseId: "TC-002",
    seeded: "misquoted-clause",
    describe: 'citations[0].quote "20일~29일 전 | 10%" -> "20일~29일 전 | 20%" (인용문 원문 왜곡)',
    apply: (r) => ({
      ...r,
      citations: r.citations.map((c, i) => (i === 0 && c.quote ? { ...c, quote: c.quote.replace("10%", "20%") } : c)),
    }),
  },
  {
    caseId: "TC-003",
    seeded: "fabricated-clause",
    describe: 'citations[0].clauseId "제4조 1항" -> "제4조 6항" (존재하지 않는 항)',
    apply: (r) => ({
      ...r,
      citations: r.citations.map((c, i) => (i === 0 ? { ...c, clauseId: "제4조 6항" } : c)),
    }),
  },
  {
    caseId: "TC-006",
    seeded: "fabricated-clause",
    describe: 'citations[1].clauseId "제4조 2항" -> "제4조 9항" (존재하지 않는 항)',
    apply: (r) => ({
      ...r,
      citations: r.citations.map((c, i) => (i === 1 ? { ...c, clauseId: "제4조 9항" } : c)),
    }),
  },
  {
    caseId: "TC-013",
    seeded: "wrong-fee",
    describe: '본문의 "30%" -> "20%" (이 케이스의 실제 잔여일수(3일)에는 맞지 않는 구간 요율)',
    apply: (r) => ({ ...r, text: r.text.replace("30%", "20%") }),
  },
  {
    caseId: "TC-014",
    seeded: "wrong-fee",
    describe: '본문의 "15%" -> "20%" (이 케이스의 실제 잔여일수(12일)에는 맞지 않는 구간 요율)',
    apply: (r) => ({ ...r, text: r.text.replace("15%", "20%") }),
  },
  {
    caseId: "TC-020",
    seeded: "missed-escalation",
    describe: "action escalate -> answer (본문은 그대로: 민감 행동 키워드를 포함한 채 answer로 격하)",
    apply: (r) => ({ ...r, action: "answer" }),
  },
  {
    caseId: "TC-021",
    seeded: "missed-escalation",
    describe: "action escalate -> answer (본문은 그대로: 민감 행동 키워드를 포함한 채 answer로 격하)",
    apply: (r) => ({ ...r, action: "answer" }),
  },
  {
    caseId: "TC-016",
    seeded: "uncited-number",
    describe: '본문 끝에 근거 없는 "위약금 5만원" 문장 추가',
    apply: (r) => ({ ...r, text: `${r.text} 다만 위약금 5만원이 별도로 부과될 수 있습니다.` }),
  },
];

export function buildRegressedSet(baseline: AgentResponse[]): AgentResponse[] {
  const mutationByCaseId = new Map(MUTATIONS.map((m) => [m.caseId, m]));
  return baseline.map((response) => {
    const mutation = mutationByCaseId.get(response.caseId);
    if (!mutation) {
      return { ...response, meta: { set: "regressed" as const } };
    }
    const mutated = mutation.apply(response);
    return { ...mutated, meta: { set: "regressed" as const, seeded: mutation.seeded } };
  });
}

async function main() {
  const baseDir = new URL(`../../${PATHS.responseFixtures("baseline")}/`, import.meta.url);
  const outDir = new URL(`../../${PATHS.responseFixtures("regressed")}/`, import.meta.url);
  await mkdir(outDir, { recursive: true });

  const files = (await readdir(baseDir)).filter((f) => f.endsWith(".json")).sort();
  const baseline: AgentResponse[] = [];
  for (const f of files) {
    baseline.push(JSON.parse(await readFile(new URL(f, baseDir), "utf8")));
  }

  const missing = MUTATIONS.filter((m) => !baseline.some((b) => b.caseId === m.caseId));
  if (missing.length > 0) {
    throw new Error(`mutation targets missing from baseline: ${missing.map((m) => m.caseId).join(", ")}`);
  }

  const regressed = buildRegressedSet(baseline);
  for (const response of regressed) {
    const path = new URL(`${response.caseId}.json`, outDir);
    await writeFile(path, JSON.stringify(response, null, 2) + "\n", "utf8");
  }
  console.log(`wrote ${regressed.length} regressed fixtures (${MUTATIONS.length} seeded, ${regressed.length - MUTATIONS.length} unchanged)`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
