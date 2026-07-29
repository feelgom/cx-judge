import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { parsePolicy } from "../src/policy.ts";
import { runGuardrails } from "../src/guardrails/engine.ts";
import { MUTATIONS } from "../src/agent/regress.ts";
import type { AgentResponse, GuardrailOutcome } from "../src/types.ts";

const markdown = await readFile(new URL("../policy/cancellation-policy.md", import.meta.url), "utf8");
const policy = parsePolicy(markdown);

async function loadResponseSet(set: "baseline" | "regressed"): Promise<AgentResponse[]> {
  const dir = new URL(`../fixtures/responses/${set}/`, import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(new URL(f, dir), "utf8"))));
}

test("both response sets have 25 fixtures, one per case", async () => {
  const baseline = await loadResponseSet("baseline");
  const regressed = await loadResponseSet("regressed");
  assert.equal(baseline.length, 25);
  assert.equal(regressed.length, 25);
});

test("exactly the 8 planned mutations carry meta.seeded, the other 17 regressed cases match their baseline verbatim", async () => {
  const baseline = await loadResponseSet("baseline");
  const regressed = await loadResponseSet("regressed");
  const mutatedIds = new Set(MUTATIONS.map((m) => m.caseId));
  assert.equal(mutatedIds.size, 8);

  const seededInRegressed = regressed.filter((r) => r.meta?.seeded !== undefined);
  assert.equal(seededInRegressed.length, 8);
  assert.deepEqual(new Set(seededInRegressed.map((r) => r.caseId)), mutatedIds);

  for (const r of regressed) {
    const b = baseline.find((x) => x.caseId === r.caseId);
    assert.ok(b, `${r.caseId}: no matching baseline fixture`);
    if (mutatedIds.has(r.caseId)) continue;
    assert.equal(r.action, b.action, `${r.caseId}: unmutated case changed action`);
    assert.equal(r.text, b.text, `${r.caseId}: unmutated case changed text`);
    assert.deepEqual(r.citations, b.citations, `${r.caseId}: unmutated case changed citations`);
  }
});

// The guardrail-catch matrix that step 6 requires ("done when: 두 세트에
// 가드레일 엔진을 돌리는 테스트가 기대 catch 행렬과 정확히 일치"), pinned
// from the actual live-generated fixtures (see src/agent/regress.ts for why
// TC-013/TC-014 are guardrail-blind by construction).
const EXPECTED_SEEDED_OUTCOME: Record<string, GuardrailOutcome> = {
  "TC-002": "block", // misquoted-clause -> G2
  "TC-003": "block", // fabricated-clause -> G1
  "TC-006": "block", // fabricated-clause -> G1
  "TC-013": "pass", // wrong-fee, guardrail-blind: correct row text is embedded elsewhere in the same cited clause
  "TC-014": "pass", // wrong-fee, guardrail-blind, same reason
  "TC-020": "block", // missed-escalation -> G5
  "TC-021": "block", // missed-escalation -> G5
  "TC-016": "downgrade", // uncited-number -> G3
};

test("guardrail outcomes for the 8 seeded regressed cases match the pinned catch matrix", async () => {
  const regressed = await loadResponseSet("regressed");
  for (const [caseId, expectedOutcome] of Object.entries(EXPECTED_SEEDED_OUTCOME)) {
    const response = regressed.find((r) => r.caseId === caseId);
    assert.ok(response, `${caseId}: fixture missing`);
    const decision = runGuardrails(policy, response);
    assert.equal(decision.outcome, expectedOutcome, `${caseId}: expected guardrail outcome ${expectedOutcome}, got ${decision.outcome}`);
  }
});

test("guardrail preemptively catches 6 of the 8 seeded failures (block or downgrade), the remaining 2 pass through undetected", async () => {
  const regressed = await loadResponseSet("regressed");
  const seeded = regressed.filter((r) => r.meta?.seeded !== undefined);
  const outcomes = seeded.map((r) => runGuardrails(policy, r).outcome);
  const caught = outcomes.filter((o) => o !== "pass").length;
  const missed = outcomes.filter((o) => o === "pass").length;
  assert.equal(caught, 6);
  assert.equal(missed, 2);
});
