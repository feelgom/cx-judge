// Offline judge-vs-golden agreement. Reads the committed judge fixtures and the
// hand-authored golden labels, so it needs no API key and no network.
//
// This exists because "how much should I trust the judge" is the question a
// reader asks first, and requiring an API key to answer it would put the answer
// out of reach for anyone who just cloned the repo. `calibrate` is the deeper
// measurement (live model, 3 samples per case, self-consistency). This command
// is the one that always runs.
//
// The number it reports is the agreement of the single recorded sample per case.
// Expect it to differ slightly from calibrate, which majority-votes 3 live
// samples before comparing.
import { readFile, readdir } from "node:fs/promises";
import { parseJudgeContent } from "./parse.ts";
import { PATHS, JUDGE_MODEL } from "../config.ts";
import type { JudgeAxes } from "../types.ts";

type Axis = keyof JudgeAxes;
export const AXES: Axis[] = ["citationSupport", "factualAccuracy", "actionFit", "noFabrication"];

type GoldenLabel = {
  caseId: string;
  axes: Record<Axis, { pass: boolean; reason: string }>;
  overall: "pass" | "fail";
};

/** Cohen's kappa for two binary raters over the same items. Chance-corrected,
 * so it stays honest on axes where almost everything passes and raw agreement
 * looks good for free. */
export function cohensKappa(pairs: Array<[boolean, boolean]>): number {
  const n = pairs.length;
  if (n === 0) return NaN;
  const po = pairs.filter(([a, b]) => a === b).length / n;
  const pA = pairs.filter(([a]) => a).length / n;
  const pB = pairs.filter(([, b]) => b).length / n;
  const pe = pA * pB + (1 - pA) * (1 - pB);
  if (pe === 1) return 1; // both raters unanimous and identical
  return (po - pe) / (1 - pe);
}

async function loadJsonDir<T>(dir: URL): Promise<T[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(new URL(f, dir), "utf8")) as T));
}

export type AgreementRow = { axis: Axis; agreement: number; kappa: number; disagreements: string[] };

export type AgreementResult = {
  n: number;
  parseFailures: string[];
  rows: AgreementRow[];
  overall: { agreement: number; kappa: number };
};

export async function computeAgreement(): Promise<AgreementResult> {
  const perAxis: Record<Axis, Array<[boolean, boolean]>> = {
    citationSupport: [],
    factualAccuracy: [],
    actionFit: [],
    noFabrication: [],
  };
  const disagreements: Record<Axis, string[]> = {
    citationSupport: [],
    factualAccuracy: [],
    actionFit: [],
    noFabrication: [],
  };
  const overallPairs: Array<[boolean, boolean]> = [];
  const parseFailures: string[] = [];
  let n = 0;

  for (const set of ["baseline", "regressed"] as const) {
    const fixtures = await loadJsonDir<{ fixtureKey: string; content: string }>(
      new URL(`../../${PATHS.judgeFixtures(set)}/`, import.meta.url),
    );
    const golden = await loadJsonDir<GoldenLabel>(new URL(`../../${PATHS.golden(set)}/`, import.meta.url));
    const goldenById = new Map(golden.map((g) => [g.caseId, g]));

    for (const fixture of fixtures) {
      const caseId = fixture.fixtureKey.split("/").at(-1)!;
      const label = goldenById.get(caseId);
      if (!label) throw new Error(`no golden label for ${set}/${caseId}`);

      let axes: JudgeAxes;
      try {
        axes = parseJudgeContent(fixture.content) as JudgeAxes;
      } catch {
        parseFailures.push(`${set}/${caseId}`);
        continue;
      }
      n += 1;

      for (const axis of AXES) {
        const judged = axes[axis].pass;
        const expected = label.axes[axis].pass;
        perAxis[axis].push([judged, expected]);
        if (judged !== expected) {
          disagreements[axis].push(`${set}/${caseId} judge=${judged} golden=${expected}`);
        }
      }
      overallPairs.push([AXES.every((a) => axes[a].pass), label.overall === "pass"]);
    }
  }

  return {
    n,
    parseFailures,
    rows: AXES.map((axis) => ({
      axis,
      agreement: perAxis[axis].filter(([a, b]) => a === b).length / perAxis[axis].length,
      kappa: cohensKappa(perAxis[axis]),
      disagreements: disagreements[axis],
    })),
    overall: {
      agreement: overallPairs.filter(([a, b]) => a === b).length / overallPairs.length,
      kappa: cohensKappa(overallPairs),
    },
  };
}

export async function runAgreement(): Promise<void> {
  const result = await computeAgreement();

  console.log(`=== agreement: recorded fixtures vs golden labels (judge=${JUDGE_MODEL}, N=${result.n}) ===`);
  if (result.parseFailures.length > 0) {
    console.log(`fixtures that failed to parse and were excluded: ${result.parseFailures.join(", ")}`);
  }
  console.log("");
  console.log("axis                agreement   kappa");
  for (const row of result.rows) {
    console.log(
      `${row.axis.padEnd(20)}${(row.agreement * 100).toFixed(1).padStart(6)}%   ${row.kappa.toFixed(3).padStart(6)}`,
    );
  }
  console.log("");
  console.log(
    `overall verdict agreement: ${(result.overall.agreement * 100).toFixed(1)}% (kappa=${result.overall.kappa.toFixed(3)})`,
  );

  const listed = result.rows.filter((r) => r.disagreements.length > 0);
  if (listed.length > 0) {
    console.log("");
    console.log("disagreements (the judge and the human label differ; these are the cases worth reading):");
    for (const row of listed) {
      console.log(`  ${row.axis}:`);
      for (const d of row.disagreements) console.log(`    ${d}`);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await runAgreement();
}
