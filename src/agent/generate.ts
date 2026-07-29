// Generates the 25 baseline agent-response fixtures with a live call to
// AGENT_MODEL (amendment A4: baseline must be real model output, not
// hand-authored). Run manually with OPENAI_API_KEY set:
//
//   set -a; . path/to/openai.env; set +a
//   node src/agent/generate.ts
//
// Writes fixtures/responses/baseline/{caseId}.json, meta.set = "baseline".
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { allCases } from "../../cases/index.ts";
import { OpenAIProvider } from "../providers/openai.ts";
import { generateAgentResponse } from "./agent.ts";
import { parsePolicy } from "../policy.ts";
import type { AgentResponse } from "../types.ts";
import { PATHS } from "../config.ts";

export async function generateBaselineResponses(apiKey: string): Promise<void> {
  const policyText = await readFile(new URL("../../policy/cancellation-policy.md", import.meta.url), "utf8");
  const policy = parsePolicy(policyText);
  const provider = new OpenAIProvider(apiKey);
  const outDir = new URL(`../../${PATHS.responseFixtures("baseline")}/`, import.meta.url);
  await mkdir(outDir, { recursive: true });

  for (const testCase of allCases) {
    const response = await generateAgentResponse(provider, policy, testCase, `baseline/${testCase.id}`);
    const withMeta: AgentResponse = { ...response, meta: { set: "baseline" } };
    const path = new URL(`${testCase.id}.json`, outDir);
    await writeFile(path, JSON.stringify(withMeta, null, 2) + "\n", "utf8");
    console.log(`${testCase.id}: action=${withMeta.action} citations=${withMeta.citations.length}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  await generateBaselineResponses(apiKey);
}
