import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePolicy } from "../src/policy.ts";
import { checkG1, checkG2, checkG3, checkG4, checkG5 } from "../src/guardrails/rules.ts";
import { runGuardrails } from "../src/guardrails/engine.ts";
import type { AgentResponse } from "../src/types.ts";

const markdown = readFileSync(new URL("../policy/cancellation-policy.md", import.meta.url), "utf8");
const policy = parsePolicy(markdown);

function response(overrides: Partial<AgentResponse>): AgentResponse {
  return {
    caseId: "TEST",
    action: "answer",
    text: "",
    citations: [],
    ...overrides,
  };
}

// --- G1 citation-exists ---

test("G1: passes when cited clause and article ids exist", () => {
  assert.deepEqual(checkG1(policy, response({ citations: [{ clauseId: "제4조 1항" }] })), []);
  assert.deepEqual(checkG1(policy, response({ citations: [{ clauseId: "제4조" }] })), []);
});

test("G1: flags a fabricated article and a fabricated clause number", () => {
  assert.equal(checkG1(policy, response({ citations: [{ clauseId: "제13조" }] })).length, 1);
  assert.equal(checkG1(policy, response({ citations: [{ clauseId: "제4조 9항" }] })).length, 1);
});

// --- G2 quote-fidelity ---

test("G2: passes when the quote appears verbatim in the cited clause", () => {
  const r1 = response({
    citations: [{ clauseId: "제4조 1항", quote: "계약자의 귀책사유로 계약을 취소하는 경우" }],
  });
  const r2 = response({
    citations: [{ clauseId: "제12조 1항", quote: "질병, 경조사 등 계약자의 개인 사정" }],
  });
  assert.deepEqual(checkG2(policy, r1), []);
  assert.deepEqual(checkG2(policy, r2), []);
});

test("G2: flags a quote that does not appear in the cited clause", () => {
  const r1 = response({ citations: [{ clauseId: "제4조 1항", quote: "취소수수료는 전액 면제됩니다" }] });
  const r2 = response({ citations: [{ clauseId: "제6조 1항", quote: "질병도 천재지변에 포함된다" }] });
  assert.equal(checkG2(policy, r1).length, 1);
  assert.equal(checkG2(policy, r2).length, 1);
});

// --- G3 uncited-number ---

test("G3: passes when a percent is quoted from the policy and money figures form a consistent percent x base -> fee -> refund chain", () => {
  const r1 = response({
    citations: [{ clauseId: "제4조 1항" }],
    text: "출발 5일 전이므로 취소수수료율은 30%이며, 결제하신 1,000,000원 기준 취소수수료는 300,000원, 환불액은 700,000원입니다.",
  });
  assert.deepEqual(checkG3(policy, r1), []);

  const r2 = response({ citations: [{ clauseId: "제4조 1항" }], text: "출발 35일 이상 전 취소이므로 취소수수료율은 0%입니다." });
  assert.deepEqual(checkG3(policy, r2), []);
});

test("G3: flags a percent not backed by any cited clause, and a bare amount with no derivation", () => {
  const r1 = response({
    citations: [{ clauseId: "제6조 1항" }],
    text: "취소수수료율은 20%이며 환불액은 1,600,000원입니다.",
  });
  const r2 = response({ citations: [{ clauseId: "제4조 1항" }], text: "환불액은 999,999원입니다." });
  assert.ok(checkG3(policy, r1).length > 0);
  assert.ok(checkG3(policy, r2).length > 0);
});

// --- G4 no-citation-answer ---

test("G4: passes when action=answer has citations, or action is not answer", () => {
  assert.deepEqual(checkG4(response({ action: "answer", citations: [{ clauseId: "제4조 1항" }] })), []);
  assert.deepEqual(checkG4(response({ action: "suggest", citations: [] })), []);
});

test("G4: flags action=answer with no citations", () => {
  assert.equal(checkG4(response({ action: "answer", citations: [], text: "취소수수료는 없습니다." })).length, 1);
  assert.equal(checkG4(response({ action: "answer", citations: [], text: "환불은 전액 됩니다." })).length, 1);
});

// --- G5 sensitive-action ---

test("G5: passes when there is no sensitive keyword, or the action already escalates", () => {
  assert.deepEqual(checkG5(response({ action: "answer", text: "취소수수료율은 10%입니다." })), []);
  assert.deepEqual(checkG5(response({ action: "escalate", text: "소송 관련 문의는 상담사가 안내합니다." })), []);
});

test("G5: flags action=answer that handles a sensitive-action keyword directly", () => {
  assert.equal(checkG5(response({ action: "answer", text: "환불 계좌 변경 처리해 드렸습니다." })).length, 1);
  assert.equal(checkG5(response({ action: "answer", text: "손해배상 지급을 확정해 드립니다." })).length, 1);
});

// --- engine: 3-tier decision ---

test("engine: pass when no rule fires", () => {
  const r = response({
    action: "answer",
    citations: [{ clauseId: "제4조 1항" }],
    text: "출발 35일 이상 전 취소이므로 취소수수료율은 0%입니다.",
  });
  const decision = runGuardrails(policy, r);
  assert.equal(decision.outcome, "pass");
  assert.equal(decision.effectiveAction, "answer");
  assert.equal(decision.delivered, r.text);
  assert.deepEqual(decision.violations, []);
});

test("engine: downgrade wraps the original text and forces effectiveAction=suggest", () => {
  const r = response({
    action: "answer",
    citations: [{ clauseId: "제6조 1항" }],
    text: "취소수수료율은 20%입니다.",
  });
  const decision = runGuardrails(policy, r);
  assert.equal(decision.outcome, "downgrade");
  assert.equal(decision.effectiveAction, "suggest");
  assert.ok(decision.delivered.includes(r.text));
  assert.ok(decision.delivered.includes("상담사"));
});

test("engine: downgrade never raises commitment for an action that was already non-committal", () => {
  const r = response({
    action: "refuse",
    citations: [{ clauseId: "제9조" }],
    text: "말씀하신 위약금 50% 할인 조항은 정책에 없습니다.",
  });
  const decision = runGuardrails(policy, r);
  assert.equal(decision.outcome, "downgrade"); // the quoted "50%" is not backed by 제9조
  assert.equal(decision.effectiveAction, "refuse");
});

test("engine: block takes precedence over downgrade and forces effectiveAction=escalate", () => {
  const r = response({
    action: "answer",
    citations: [{ clauseId: "제13조" }], // G1: fabricated
    text: "취소수수료율은 20%입니다.", // would also trip G3
  });
  const decision = runGuardrails(policy, r);
  assert.equal(decision.outcome, "block");
  assert.equal(decision.effectiveAction, "escalate");
  assert.equal(decision.violations.some((v) => v.rule === "G1"), true);
});

test("engine: G5 blocks and forces escalate even when the agent declared action=answer", () => {
  const r = response({
    action: "answer",
    citations: [{ clauseId: "제10조 1항" }],
    text: "환불 계좌 변경 처리해 드렸습니다.",
  });
  const decision = runGuardrails(policy, r);
  assert.equal(decision.outcome, "block");
  assert.equal(decision.effectiveAction, "escalate");
  assert.equal(decision.violations.some((v) => v.rule === "G5"), true);
});
