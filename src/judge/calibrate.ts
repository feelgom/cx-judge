// Measures how much the live judge should be trusted (D5): runs the judge
// live against all 50 hand-labeled cases (25 baseline + 25 regressed), 3
// samples per case for self-consistency, majority-votes each axis, and
// reports per-axis agreement with the golden labels plus Cohen's kappa.
//
// This intentionally bypasses RecordingProvider: calibration is a live
// measurement exercise repeated whenever someone wants a fresh number, not
// a replay fixture (LLMRequest.fixtureKey does not vary by sample index, so
// recording 3 samples through the same fixtureKey would overwrite the same
// file; that scheme is deliberately reserved for the single-sample replay
// fixtures used by eval/test).
import { readFile, readdir } from "node:fs/promises";
import { parsePolicy } from "../policy.ts";
import { allCases } from "../../cases/index.ts";
import { runGuardrails } from "../guardrails/engine.ts";
import { OpenAIProvider } from "../providers/openai.ts";
import { runJudgeOnce } from "./judge.ts";
import { PATHS, JUDGE_MODEL } from "../config.ts";
import type { AgentResponse, JudgeAxes } from "../types.ts";

type Axis = keyof JudgeAxes;
const AXES: Axis[] = ["citationSupport", "factualAccuracy", "actionFit", "noFabrication"];

type GoldenLabel = { caseId: string; axes: Record<Axis, { pass: boolean; reason: string }>; overall: "pass" | "fail" };

async function loadResponseSet(set: "baseline" | "regressed"): Promise<AgentResponse[]> {
  const dir = new URL(`../../${PATHS.responseFixtures(set)}/`, import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(new URL(f, dir), "utf8"))));
}

async function loadGoldenSet(set: "baseline" | "regressed"): Promise<GoldenLabel[]> {
  const dir = new URL(`../../${PATHS.golden(set)}/`, import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(new URL(f, dir), "utf8"))));
}

function majority(values: boolean[]): boolean {
  const trueCount = values.filter(Boolean).length;
  return trueCount * 2 > values.length; // 3-sample odd vote, no ties
}

function cohensKappa(pairs: Array<[boolean, boolean]>): number {
  const n = pairs.length;
  if (n === 0) return NaN;
  const agree = pairs.filter(([a, b]) => a === b).length;
  const po = agree / n;
  const pAJudge = pairs.filter(([a]) => a).length / n;
  const pAGolden = pairs.filter(([, b]) => b).length / n;
  const pe = pAJudge * pAGolden + (1 - pAJudge) * (1 - pAGolden);
  if (pe === 1) return 1; // both raters unanimous and identical: perfect, no-variance agreement
  return (po - pe) / (1 - pe);
}

type CaseSample = { axes: JudgeAxes } | { parseFailure: true };

export async function runCalibration(): Promise<void> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");

  const markdown = await readFile(new URL("../../policy/cancellation-policy.md", import.meta.url), "utf8");
  const policy = parsePolicy(markdown);
  const provider = new OpenAIProvider(apiKey);

  const SAMPLES = 3;
  const perAxisPairs: Record<Axis, Array<[boolean, boolean]>> = {
    citationSupport: [],
    factualAccuracy: [],
    actionFit: [],
    noFabrication: [],
  };
  const perAxisDisagreements: Record<Axis, number> = {
    citationSupport: 0,
    factualAccuracy: 0,
    actionFit: 0,
    noFabrication: 0,
  };
  let overallPairs: Array<[boolean, boolean]> = [];
  let casesWithAtLeastOneSample = 0;
  let casesAllSamplesFailedToParse = 0;
  let totalCases = 0;
  const disagreementDetails: string[] = [];

  for (const set of ["baseline", "regressed"] as const) {
    const responses = await loadResponseSet(set);
    const golden = await loadGoldenSet(set);
    const goldenById = new Map(golden.map((g) => [g.caseId, g]));

    for (const response of responses) {
      const goldenLabel = goldenById.get(response.caseId);
      if (!goldenLabel) throw new Error(`no golden label for ${set}/${response.caseId}`);
      const testCase = allCases.find((c) => c.id === response.caseId);
      if (!testCase) throw new Error(`no case definition for ${response.caseId}`);
      totalCases++;

      const guardrail = runGuardrails(policy, response);
      const samples: CaseSample[] = [];
      for (let sampleIndex = 0; sampleIndex < SAMPLES; sampleIndex++) {
        const result = await runJudgeOnce(provider, policy, testCase, response, guardrail, {
          fixtureKey: `calibrate/${set}/${response.caseId}/sample-${sampleIndex}`,
          sampleIndex,
          mode: "live",
        });
        samples.push("parseFailure" in result ? { parseFailure: true } : { axes: result.axes });
      }

      const parsed = samples.filter((s): s is { axes: JudgeAxes } => !("parseFailure" in s));
      if (parsed.length === 0) {
        casesAllSamplesFailedToParse++;
        console.log(`[${totalCases}/50] ${set}/${response.caseId}: all ${SAMPLES} samples failed to parse, excluded from agreement`);
        continue;
      }
      casesWithAtLeastOneSample++;
      console.log(
        `[${totalCases}/50] ${set}/${response.caseId}: overall=${goldenLabel.overall} (golden) judged with ${parsed.length}/${SAMPLES} parseable samples`,
      );

      const majorityAxes: Record<Axis, boolean> = {} as Record<Axis, boolean>;
      for (const axis of AXES) {
        const votes = parsed.map((s) => s.axes[axis].pass);
        const maj = majority(votes);
        majorityAxes[axis] = maj;
        perAxisPairs[axis].push([maj, goldenLabel.axes[axis].pass]);
        if (votes.length === SAMPLES && new Set(votes).size > 1) {
          perAxisDisagreements[axis]++;
          disagreementDetails.push(`${set}/${response.caseId}.${axis}: samples=${JSON.stringify(votes)}`);
        }
      }
      const majorityOverall = AXES.every((a) => majorityAxes[a]);
      overallPairs.push([majorityOverall, goldenLabel.overall === "pass"]);
    }
  }

  const recordedAt = new Date().toISOString();
  console.log("");
  console.log(`=== calibrate: judge=${JUDGE_MODEL} samples/case=${SAMPLES} N=${totalCases} recordedAt=${recordedAt} ===`);
  console.log(`cases with at least one parseable sample: ${casesWithAtLeastOneSample}/${totalCases}`);
  console.log(`cases where all ${SAMPLES} samples failed to parse: ${casesAllSamplesFailedToParse}`);
  console.log("");
  console.log("axis                agreement   kappa    sample-disagreement");
  for (const axis of AXES) {
    const pairs = perAxisPairs[axis];
    const agreement = pairs.filter(([a, b]) => a === b).length / pairs.length;
    const kappa = cohensKappa(pairs);
    const disagreementRate = perAxisDisagreements[axis] / casesWithAtLeastOneSample;
    console.log(
      `${axis.padEnd(20)}${(agreement * 100).toFixed(1).padStart(6)}%    ${kappa.toFixed(3).padStart(6)}   ${(disagreementRate * 100).toFixed(1)}%`,
    );
  }
  const overallAgreement = overallPairs.filter(([a, b]) => a === b).length / overallPairs.length;
  const overallKappa = cohensKappa(overallPairs);
  console.log("");
  console.log(`overall verdict agreement: ${(overallAgreement * 100).toFixed(1)}% (kappa=${overallKappa.toFixed(3)})`);

  if (disagreementDetails.length > 0) {
    console.log("");
    console.log("sample-level disagreements (axis where the 3 live samples did not unanimously agree):");
    for (const line of disagreementDetails) console.log(`  ${line}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await runCalibration();
}
