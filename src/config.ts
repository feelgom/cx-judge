// Single place for model ids, paths, and defaults (D9).
//
// Verified request shape for both models (amendments A1/A2, checked against
// the live API before this file was written):
//
//   POST https://api.openai.com/v1/chat/completions
//   {
//     "model": "gpt-5-mini" | "gpt-4.1-mini",
//     "messages": [{"role":"system","content":"..."}, {"role":"user","content":"..."}],
//     "max_completion_tokens": 2000,               // gpt-5-mini spends reasoning tokens; below ~2000 it truncates before any content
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
  golden: (set: "baseline" | "regressed") => `golden/${set}`,
  baseline: "baselines/baseline.json",
} as const;

export const JUDGE_MAX_COMPLETION_TOKENS = 2000;
export const AGENT_MAX_COMPLETION_TOKENS = 1200;
