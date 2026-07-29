import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parsePolicy,
  feeRateForDaysRemaining,
  daysUntilDeparture,
  clauseExists,
  getClauseText,
} from "../src/policy.ts";

const markdown = readFileSync(new URL("../policy/cancellation-policy.md", import.meta.url), "utf8");
const policy = parsePolicy(markdown);

test("parses all 12 articles", () => {
  assert.equal(policy.articles.size, 12);
  for (let i = 1; i <= 12; i++) assert.ok(policy.articles.has(`제${i}조`), `제${i}조 missing`);
});

test("parses clause-level ids for a multi-clause article", () => {
  assert.ok(policy.clauses.has("제4조 1항"));
  assert.ok(policy.clauses.has("제4조 2항"));
  assert.ok(policy.clauses.has("제4조 3항"));
  assert.equal(policy.articles.get("제4조")?.clauseIds.length, 3);
});

test("clauseExists is true for real ids and false for fabricated ones", () => {
  assert.equal(clauseExists(policy, "제4조"), true);
  assert.equal(clauseExists(policy, "제4조 2항"), true);
  assert.equal(clauseExists(policy, "제13조"), false);
  assert.equal(clauseExists(policy, "제4조 9항"), false);
});

test("getClauseText returns the clause body", () => {
  const text = getClauseText(policy, "제12조 1항");
  assert.ok(text?.includes("질병"));
  assert.ok(text?.includes("경조사"));
});

test("fee table has 6 rows", () => {
  assert.equal(policy.feeTable.length, 6);
});

test("feeRateForDaysRemaining matches the documented boundaries", () => {
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 30), 0);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 45), 0);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 29), 10);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 20), 10);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 19), 15);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 10), 15);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 9), 20);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 8), 20);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 7), 30);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 1), 30);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, 0), 50);
  assert.equal(feeRateForDaysRemaining(policy.feeTable, -1), null);
});

test("daysUntilDeparture computes full-day differences", () => {
  assert.equal(daysUntilDeparture("2026-01-01", "2026-01-31"), 30);
  assert.equal(daysUntilDeparture("2026-01-01", "2026-01-01"), 0);
  assert.equal(daysUntilDeparture("2026-01-01", "2026-01-08"), 7);
});
