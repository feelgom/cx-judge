import type { LLMProvider } from "../providers/types.ts";
import type { Policy } from "../policy.ts";
import type { TestCase, AgentResponse, GuardrailDecision, JudgeVerdict, JudgeAxes, AxisResult } from "../types.ts";
import { JUDGE_MODEL, JUDGE_MAX_COMPLETION_TOKENS } from "../config.ts";
import { buildJudgeSystemPrompt, buildJudgeUserPrompt, JUDGE_RESPONSE_SCHEMA } from "./prompt.ts";
import { parseJudgeContent, type JudgeAxesRaw } from "./parse.ts";

export type JudgeMode = "replay" | "live";

export type JudgeResult = JudgeVerdict | { parseFailure: true };

function toAxisResult(raw: JudgeAxesRaw["citationSupport"]): AxisResult {
  return { pass: raw.pass, reason: raw.reason, evidence: raw.evidence ?? undefined };
}

function toAxes(raw: JudgeAxesRaw): JudgeAxes {
  return {
    citationSupport: toAxisResult(raw.citationSupport),
    factualAccuracy: toAxisResult(raw.factualAccuracy),
    actionFit: toAxisResult(raw.actionFit),
    noFabrication: toAxisResult(raw.noFabrication),
  };
}

function buildVerdict(caseId: string, raw: JudgeAxesRaw, rawContent: string): JudgeVerdict {
  const axes = toAxes(raw);
  const overall = Object.values(axes).every((a) => a.pass) ? "pass" : "fail";
  return { caseId, axes, overall, raw: rawContent };
}

/** One judge call for one case. Parsing follows D8: live mode retries once on
 * a parse failure (a fresh call, since a malformed response is not
 * reproducible by resending the same request); replay mode fails immediately,
 * since a broken fixture should never be silently masked by a retry that
 * would just hit ReplayProvider's requestHash check again. */
export async function runJudgeOnce(
  provider: LLMProvider,
  policy: Policy,
  testCase: TestCase,
  response: AgentResponse,
  guardrail: GuardrailDecision,
  opts: { fixtureKey: string; sampleIndex: number; mode: JudgeMode },
): Promise<JudgeResult> {
  const request = {
    provider: "openai",
    model: JUDGE_MODEL,
    system: buildJudgeSystemPrompt(),
    messages: [{ role: "user" as const, content: buildJudgeUserPrompt(policy, testCase, response, guardrail) }],
    maxTokens: JUDGE_MAX_COMPLETION_TOKENS,
    responseFormat: { name: "judge_verdict", schema: JUDGE_RESPONSE_SCHEMA },
    sampleIndex: opts.sampleIndex,
    fixtureKey: opts.fixtureKey,
  };

  const result = await provider.complete(request);

  try {
    const raw = parseJudgeContent(result.content);
    return buildVerdict(testCase.id, raw, result.content);
  } catch {
    if (opts.mode !== "live") return { parseFailure: true };
    const retry = await provider.complete(request);
    try {
      const raw = parseJudgeContent(retry.content);
      return buildVerdict(testCase.id, raw, retry.content);
    } catch {
      return { parseFailure: true };
    }
  }
}
