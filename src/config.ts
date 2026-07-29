// Single place for model ids, paths, and defaults (D9).
//
// Verified request shape for both models (amendments A1/A2, checked against
// the live API before this file was written):
//
//   POST https://api.openai.com/v1/chat/completions
//   {
//     "model": "gpt-5-mini" | "gpt-4.1-mini",
//     "messages": [{"role":"system","content":"..."}, {"role":"user","content":"..."}],
//     "max_completion_tokens": 4000,               // see JUDGE_MAX_COMPLETION_TOKENS below for why this number
//     "response_format": {
//       "type": "json_schema",
//       "json_schema": { "name": "...", "strict": true, "schema": { ...,"additionalProperties": false } }
//     }
//     // "temperature" omitted for gpt-5-mini: the API rejects it (400 invalid_request_error).
//     // gpt-4.1-mini accepts temperature; the agent generator sends 0.4 for baseline generation.
//   }

export const JUDGE_MODEL = "gpt-5-mini";
export const AGENT_MODEL = "gpt-4.1-mini";

export const PATHS = {
  policy: "policy/cancellation-policy.md",
  cases: "cases/index.ts",
  responseFixtures: (set: "baseline" | "regressed") => `fixtures/responses/${set}`,
  judgeFixtures: (set: "baseline" | "regressed") => `fixtures/judge/${set}`,
  // Root for ReplayProvider/RecordingProvider's fixtureDir. LLMRequest.fixtureKey
  // already carries the "{set}/{caseId}" prefix (see judge/judge.ts), so the
  // provider's fixtureDir must be the *root*, not fixtures/judge/{set} again,
  // or the path doubles into fixtures/judge/{set}/{set}/{caseId}.json.
  judgeFixturesRoot: "fixtures/judge",
  golden: (set: "baseline" | "regressed") => `golden/${set}`,
  baseline: "baselines/baseline.json",
} as const;

// At 2000 the judge returned empty content on 2 of 25 baseline cases: gpt-5-mini
// spent the entire budget on reasoning tokens and finished with reason "length"
// before writing a verdict. The harness surfaced those as parse failures, which
// is the correct behaviour (a missing verdict must never be scored as a pass),
// and 4000 leaves enough headroom for the longest cases. maxTokens is part of the
// canonical request, so changing this number invalidates every judge fixture hash
// and forces a re-record. That is the intended cost of touching judge settings.
export const JUDGE_MAX_COMPLETION_TOKENS = 4000;
export const AGENT_MAX_COMPLETION_TOKENS = 1200;
