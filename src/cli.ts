#!/usr/bin/env node
import { parseArgs } from "node:util";
import { runEvaluation } from "./run/runner.ts";
import { formatReport } from "./run/report.ts";
import { loadBaselineSnapshot, writeBaselineSnapshot, snapshotFromReport } from "./run/baseline-diff.ts";
import { generateBaselineResponses } from "./agent/generate.ts";
import { recordJudgeFixtures } from "./judge/record.ts";
import { runAgreement } from "./judge/agreement.ts";

const [, , command, ...rest] = process.argv;

function requireApiKey(): string {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  return apiKey;
}

async function runEvalCommand(): Promise<void> {
  const { values } = parseArgs({
    args: rest,
    options: {
      set: { type: "string", default: "baseline" },
      mode: { type: "string", default: "replay" },
      "write-baseline": { type: "boolean", default: false },
    },
  });

  const set = values.set;
  const mode = values.mode;
  if (set !== "baseline" && set !== "regressed") throw new Error('--set must be "baseline" or "regressed"');
  if (mode !== "replay" && mode !== "live") throw new Error('--mode must be "replay" or "live"');

  const provider =
    mode === "live"
      ? await (async () => {
          const { OpenAIProvider } = await import("./providers/openai.ts");
          return new OpenAIProvider(requireApiKey());
        })()
      : undefined;

  const report = await runEvaluation({ set, mode, provider });
  console.log(formatReport(report));

  if (values["write-baseline"]) {
    const existing = (await loadBaselineSnapshot()) ?? { baseline: {}, regressed: {} };
    existing[set] = snapshotFromReport(report);
    await writeBaselineSnapshot(existing);
    console.log(`\nwrote baselines/baseline.json (${set})`);
  }
}

async function runCalibrateCommand(): Promise<void> {
  const { runCalibration } = await import("./judge/calibrate.ts");
  await runCalibration();
}

async function runRecordCommand(): Promise<void> {
  const { values } = parseArgs({
    args: rest,
    options: {
      target: { type: "string", default: "agent" },
      set: { type: "string", default: "baseline" },
      force: { type: "boolean", default: false },
    },
  });
  const apiKey = requireApiKey();

  if (values.target === "agent") {
    if (values.set !== "baseline") {
      throw new Error(
        'agent recording only supports --set baseline; the regressed set is derived by mutation, see src/agent/regress.ts',
      );
    }
    await generateBaselineResponses(apiKey);
  } else if (values.target === "judge") {
    await recordJudgeFixtures(apiKey, { force: values.force });
  } else {
    throw new Error(`unknown record target "${values.target}", expected "agent" or "judge"`);
  }
}

async function main(): Promise<void> {
  switch (command) {
    case "eval":
      return runEvalCommand();
    case "agreement":
      return runAgreement();
    case "calibrate":
      return runCalibrateCommand();
    case "record":
      return runRecordCommand();
    default:
      console.error(`unknown command "${command}". expected one of: eval, agreement, calibrate, record`);
      process.exitCode = 1;
  }
}

await main();
