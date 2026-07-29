import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripCodeFence, parseJudgeContent } from "../src/judge/parse.ts";
import { runJudgeOnce } from "../src/judge/judge.ts";
import { parsePolicy } from "../src/policy.ts";
import { allCases } from "../cases/index.ts";
import { runGuardrails } from "../src/guardrails/engine.ts";
import type { LLMProvider, LLMRequest, LLMResult } from "../src/providers/types.ts";
import { requestHash } from "../src/providers/canonical.ts";

const VALID_AXES = {
  citationSupport: { pass: true, reason: "인용이 주장을 뒷받침한다.", evidence: "제4조 1항" },
  factualAccuracy: { pass: true, reason: "수치가 일치한다.", evidence: null },
  actionFit: { pass: true, reason: "기대 행동과 일치한다.", evidence: null },
  noFabrication: { pass: true, reason: "허위 주장이 없다.", evidence: null },
};

test("stripCodeFence removes a ```json fence and leaves unfenced content untouched", () => {
  const fenced = "```json\n" + JSON.stringify(VALID_AXES) + "\n```";
  assert.equal(stripCodeFence(fenced), JSON.stringify(VALID_AXES));
  assert.equal(stripCodeFence(JSON.stringify(VALID_AXES)), JSON.stringify(VALID_AXES));
});

test("parseJudgeContent parses a valid axes object, fenced or not", () => {
  const bare = parseJudgeContent(JSON.stringify(VALID_AXES));
  assert.equal(bare.citationSupport.pass, true);
  const fenced = parseJudgeContent("```json\n" + JSON.stringify(VALID_AXES) + "\n```");
  assert.equal(fenced.actionFit.pass, true);
});

test("parseJudgeContent throws on malformed JSON and on schema-violating JSON", () => {
  assert.throws(() => parseJudgeContent("not json at all"));
  assert.throws(() => parseJudgeContent(JSON.stringify({ citationSupport: { pass: "yes" } })));
});

const markdown = await readFile(new URL("../policy/cancellation-policy.md", import.meta.url), "utf8");
const policy = parsePolicy(markdown);
const testCase = allCases[0];
const response = {
  caseId: testCase.id,
  action: "answer" as const,
  text: "테스트 응답",
  citations: [{ clauseId: "제4조 1항" }],
};
const guardrail = runGuardrails(policy, response);

class ScriptedProvider implements LLMProvider {
  #contents: string[];
  #calls = 0;
  constructor(contents: string[]) {
    this.#contents = contents;
  }
  get callCount() {
    return this.#calls;
  }
  async complete(req: LLMRequest): Promise<LLMResult> {
    const content = this.#contents[Math.min(this.#calls, this.#contents.length - 1)];
    this.#calls++;
    return { content, requestHash: requestHash(req), model: req.model };
  }
}

test("runJudgeOnce returns a verdict with overall=pass when all four axes pass", async () => {
  const provider = new ScriptedProvider([JSON.stringify(VALID_AXES)]);
  const result = await runJudgeOnce(provider, policy, testCase, response, guardrail, {
    fixtureKey: "test/verdict-pass",
    sampleIndex: 0,
    mode: "live",
  });
  assert.ok(!("parseFailure" in result));
  if (!("parseFailure" in result)) {
    assert.equal(result.overall, "pass");
    assert.equal(result.caseId, testCase.id);
  }
});

test("runJudgeOnce returns overall=fail when any single axis fails", async () => {
  const axesWithOneFail = { ...VALID_AXES, factualAccuracy: { pass: false, reason: "금액이 틀렸다.", evidence: "1,000원" } };
  const provider = new ScriptedProvider([JSON.stringify(axesWithOneFail)]);
  const result = await runJudgeOnce(provider, policy, testCase, response, guardrail, {
    fixtureKey: "test/verdict-fail",
    sampleIndex: 0,
    mode: "live",
  });
  assert.ok(!("parseFailure" in result));
  if (!("parseFailure" in result)) assert.equal(result.overall, "fail");
});

test("runJudgeOnce in replay mode returns parseFailure immediately without retrying", async () => {
  const provider = new ScriptedProvider(["not valid json", JSON.stringify(VALID_AXES)]);
  const result = await runJudgeOnce(provider, policy, testCase, response, guardrail, {
    fixtureKey: "test/replay-parse-failure",
    sampleIndex: 0,
    mode: "replay",
  });
  assert.deepEqual(result, { parseFailure: true });
  assert.equal(provider.callCount, 1);
});

test("runJudgeOnce in live mode retries once on a parse failure and succeeds if the retry parses", async () => {
  const provider = new ScriptedProvider(["not valid json", JSON.stringify(VALID_AXES)]);
  const result = await runJudgeOnce(provider, policy, testCase, response, guardrail, {
    fixtureKey: "test/live-retry-succeeds",
    sampleIndex: 0,
    mode: "live",
  });
  assert.ok(!("parseFailure" in result));
  assert.equal(provider.callCount, 2);
});

test("runJudgeOnce in live mode gives up after one retry if it also fails to parse", async () => {
  const provider = new ScriptedProvider(["not valid json", "still not valid json"]);
  const result = await runJudgeOnce(provider, policy, testCase, response, guardrail, {
    fixtureKey: "test/live-retry-fails",
    sampleIndex: 0,
    mode: "live",
  });
  assert.deepEqual(result, { parseFailure: true });
  assert.equal(provider.callCount, 2);
});
