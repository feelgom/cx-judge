// Records the 50 judge fixtures (25 baseline + 25 regressed) with live calls
// to JUDGE_MODEL. Run manually with OPENAI_API_KEY set:
//
//   set -a; . path/to/openai.env; set +a
//   node src/judge/record.ts
//
// Writes fixtures/judge/{set}/{caseId}.json via RecordingProvider.
import { access, readFile, readdir } from "node:fs/promises";
import { parsePolicy } from "../policy.ts";
import { allCases } from "../../cases/index.ts";
import { runGuardrails } from "../guardrails/engine.ts";
import { OpenAIProvider } from "../providers/openai.ts";
import { RecordingProvider } from "../providers/record.ts";
import { runJudgeOnce } from "./judge.ts";
import { PATHS } from "../config.ts";
import type { AgentResponse } from "../types.ts";

async function loadResponseSet(set: "baseline" | "regressed"): Promise<AgentResponse[]> {
  const dir = new URL(`../../${PATHS.responseFixtures(set)}/`, import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(new URL(f, dir), "utf8"))));
}

async function exists(url: URL): Promise<boolean> {
  try {
    await access(url);
    return true;
  } catch {
    return false;
  }
}

// Recording makes one live call per case, so a full run is 50 calls. Skipping
// cases that already have a fixture makes the command resumable: an
// interrupted run continues where it stopped instead of paying for the whole
// set again. Pass force to re-record everything (needed after a prompt or
// model change, which the requestHash check will flag anyway).
export async function recordJudgeFixtures(apiKey: string, opts: { force?: boolean } = {}): Promise<void> {
  const markdown = await readFile(new URL("../../policy/cancellation-policy.md", import.meta.url), "utf8");
  const policy = parsePolicy(markdown);
  const openai = new OpenAIProvider(apiKey);
  const fixtureRoot = new URL(`../../${PATHS.judgeFixturesRoot}/`, import.meta.url);
  const recorder = new RecordingProvider(openai, fixtureRoot.pathname);
  let recorded = 0;
  let skipped = 0;

  for (const set of ["baseline", "regressed"] as const) {
    const responses = await loadResponseSet(set);

    for (const response of responses) {
      const testCase = allCases.find((c) => c.id === response.caseId);
      if (!testCase) throw new Error(`no case definition for ${response.caseId}`);

      const fixture = new URL(`${set}/${response.caseId}.json`, fixtureRoot);
      if (!opts.force && (await exists(fixture))) {
        skipped += 1;
        continue;
      }

      const guardrail = runGuardrails(policy, response);
      const result = await runJudgeOnce(recorder, policy, testCase, response, guardrail, {
        fixtureKey: `${set}/${response.caseId}`,
        sampleIndex: 0,
        mode: "live",
      });
      const summary = "parseFailure" in result ? "PARSE_FAILURE" : result.overall;
      recorded += 1;
      console.log(`recorded ${set}/${response.caseId}: ${summary}`);
    }
  }

  console.log(`\n${recorded} recorded, ${skipped} already present`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  await recordJudgeFixtures(apiKey, { force: process.argv.includes("--force") });
}
