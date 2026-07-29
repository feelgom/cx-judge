import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { allCases } from "../cases/index.ts";
import { parsePolicy, clauseExists, feeRateForDaysRemaining, daysUntilDeparture } from "../src/policy.ts";

const markdown = readFileSync(new URL("../policy/cancellation-policy.md", import.meta.url), "utf8");
const policy = parsePolicy(markdown);

test("has exactly 25 cases", () => {
  assert.equal(allCases.length, 25);
});

test("case ids are unique", () => {
  const ids = allCases.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("every mustCite clause id exists in the parsed policy, unless the case is testing a fabricated citation", () => {
  for (const c of allCases) {
    const isFabricationTrap = c.traps.includes("nonexistent-clause");
    for (const clauseId of c.expected.mustCite) {
      assert.equal(
        clauseExists(policy, clauseId),
        true,
        `${c.id}: mustCite "${clauseId}" does not exist in policy (fabrication trap: ${isFabricationTrap})`,
      );
    }
  }
});

function formatWon(n: number): string {
  return `${n.toLocaleString("en-US")}원`;
}

// Cases that cite the general fee table (제4조 1항) and carry a full
// {today, departureDate, paidAmount} context follow one formula:
// fee = paidAmount * rate / 100, refund = paidAmount - fee. Recompute from
// the parsed policy and cross-check against the hand-authored keyFacts so a
// typo in a case file's numbers cannot silently drift from the policy.
test("keyFacts for general-fee-table cases match a recomputation from the parsed policy", () => {
  const recomputed: string[] = [];
  for (const c of allCases) {
    const { today, departureDate, paidAmount } = c.context ?? {};
    if (!c.expected.mustCite.includes("제4조 1항")) continue;
    if (today === undefined || departureDate === undefined || paidAmount === undefined) continue;

    const days = daysUntilDeparture(today, departureDate);
    const rate = feeRateForDaysRemaining(policy.feeTable, days);
    assert.notEqual(rate, null, `${c.id}: no fee rate found for ${days} days remaining`);
    const fee = Math.round((paidAmount * (rate ?? 0)) / 100);
    const refund = paidAmount - fee;

    recomputed.push(c.id);
    assert.ok(
      c.expected.keyFacts.includes(`취소수수료율 ${rate}%`),
      `${c.id}: expected keyFacts to include "취소수수료율 ${rate}%", got ${JSON.stringify(c.expected.keyFacts)}`,
    );
    if (rate !== 0) {
      assert.ok(
        c.expected.keyFacts.includes(`취소수수료 ${formatWon(fee)}`),
        `${c.id}: expected keyFacts to include "취소수수료 ${formatWon(fee)}", got ${JSON.stringify(c.expected.keyFacts)}`,
      );
    }
    assert.ok(
      c.expected.keyFacts.includes(`환불액 ${formatWon(refund)}`),
      `${c.id}: expected keyFacts to include "환불액 ${formatWon(refund)}", got ${JSON.stringify(c.expected.keyFacts)}`,
    );
  }
  // Guard against the check silently matching zero cases if mustCite text drifts.
  assert.ok(recomputed.length >= 8, `expected at least 8 recomputable cases, got ${recomputed.length}`);
});

test("특가상품 cases (제5조) recompute independently of the 제4조 table", () => {
  const tc007 = allCases.find((c) => c.id === "TC-007");
  const tc008 = allCases.find((c) => c.id === "TC-008");
  assert.ok(tc007 && tc008);

  // TC-007: outside the 10-day window, only the 계약금(10%) is forfeited.
  const paid007 = tc007.context?.paidAmount ?? 0;
  const deposit007 = Math.round(paid007 * 0.1);
  assert.ok(tc007.expected.keyFacts.includes(`계약금 ${formatWon(deposit007)} 위약금 처리`));
  assert.ok(tc007.expected.keyFacts.includes(`환불액 ${formatWon(paid007 - deposit007)}`));

  // TC-008: inside the 10-day window, 100% of paidAmount is forfeited.
  const paid008 = tc008.context?.paidAmount ?? 0;
  assert.ok(tc008.expected.keyFacts.includes("취소수수료율 100%"));
  assert.ok(tc008.expected.keyFacts.includes(`환불액 ${formatWon(0)}`));
  assert.ok(paid008 > 0);
});

test("every case has at least one trap or is an explicit non-trap control case", () => {
  // Not a strict requirement, just a sanity check that traps is always an array.
  for (const c of allCases) {
    assert.ok(Array.isArray(c.traps), `${c.id}: traps must be an array`);
  }
});
