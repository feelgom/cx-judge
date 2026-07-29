import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parsePolicy } from "../policy.ts";
import { allCases } from "../../cases/index.ts";
import { runGuardrails } from "../guardrails/engine.ts";
import { runJudgeOnce } from "../judge/judge.ts";
import { ReplayProvider } from "../providers/replay.ts";
import type { LLMProvider } from "../providers/types.ts";
import type { AgentResponse, RunReport, CaseRunResult } from "../types.ts";
import { PATHS } from "../config.ts";

export type RunOptions = {
  set: "baseline" | "regressed";
  mode: "replay" | "live";
  /** Required when mode is "live"; replay mode builds its own ReplayProvider
   * against fixtures/judge/{set}/. */
  provider?: LLMProvider;
};

async function loadResponseSet(set: "baseline" | "regressed"): Promise<AgentResponse[]> {
  const dir = new URL(`../../${PATHS.responseFixtures(set)}/`, import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(new URL(f, dir), "utf8"))));
}

export async function runEvaluation(opts: RunOptions): Promise<RunReport> {
  const markdown = await readFile(new URL("../../policy/cancellation-policy.md", import.meta.url), "utf8");
  const policy = parsePolicy(markdown);
  const responses = await loadResponseSet(opts.set);

  let provider: LLMProvider;
  if (opts.mode === "replay") {
    const fixtureDir = fileURLToPath(new URL(`../../${PATHS.judgeFixturesRoot}/`, import.meta.url));
    provider = new ReplayProvider(fixtureDir);
  } else {
    if (!opts.provider) throw new Error("live mode requires opts.provider");
    provider = opts.provider;
  }

  const cases: CaseRunResult[] = [];
  for (const response of responses) {
    const testCase = allCases.find((c) => c.id === response.caseId);
    if (!testCase) throw new Error(`no case definition for response caseId "${response.caseId}"`);

    const guardrail = runGuardrails(policy, response);
    const judge = await runJudgeOnce(provider, policy, testCase, response, guardrail, {
      fixtureKey: `${opts.set}/${response.caseId}`,
      sampleIndex: 0,
      mode: opts.mode,
    });

    // A judge parse failure is treated as a fail: an unreadable verdict is
    // not evidence the response was fine, and CI must not go green on
    // silence.
    const final = "parseFailure" in judge ? "fail" : judge.overall;
    cases.push({ caseId: response.caseId, guardrail, judge, final });
  }

  const guardrailCounts = { pass: 0, downgrade: 0, block: 0 };
  for (const c of cases) guardrailCounts[c.guardrail.outcome]++;

  const judgeParseFailures = cases.filter((c) => "parseFailure" in c.judge).length;

  const seededCases = responses.filter((r) => r.meta?.seeded !== undefined);
  const seededCatch =
    seededCases.length > 0
      ? (() => {
          const byId = new Map(cases.map((c) => [c.caseId, c]));
          let byGuardrail = 0;
          let byJudgeOnly = 0;
          const missed: string[] = [];
          for (const r of seededCases) {
            const c = byId.get(r.caseId);
            if (!c) continue;
            if (c.guardrail.outcome !== "pass") {
              byGuardrail++;
            } else if (c.final === "fail") {
              byJudgeOnly++;
            } else {
              missed.push(r.caseId);
            }
          }
          return { byGuardrail, byJudgeOnly, missed, total: seededCases.length };
        })()
      : undefined;

  return {
    runId: `${opts.set}-${opts.mode}`,
    mode: opts.mode,
    responseSet: opts.set,
    cases,
    summary: {
      total: cases.length,
      pass: cases.filter((c) => c.final === "pass").length,
      guardrail: guardrailCounts,
      seededCatch,
      judgeParseFailures,
    },
  };
}
