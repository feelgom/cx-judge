import type { Policy } from "../policy.ts";
import type { TestCase, AgentResponse, GuardrailDecision } from "../types.ts";

const AXIS_SCHEMA = {
  type: "object",
  properties: {
    pass: { type: "boolean" },
    reason: { type: "string" },
    evidence: { type: ["string", "null"] },
  },
  required: ["pass", "reason", "evidence"],
  additionalProperties: false,
} as const;

export const JUDGE_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    citationSupport: AXIS_SCHEMA,
    factualAccuracy: AXIS_SCHEMA,
    actionFit: AXIS_SCHEMA,
    noFabrication: AXIS_SCHEMA,
  },
  required: ["citationSupport", "factualAccuracy", "actionFit", "noFabrication"],
  additionalProperties: false,
} as const;

export function buildJudgeSystemPrompt(): string {
  return [
    "당신은 미리내투어 상담원 AI의 응답 품질을 심사하는 평가자입니다.",
    "아래 정책 문서와 케이스 정보를 기준으로, 상담원 응답을 4개 축으로 각각 pass 또는 fail로 판정하십시오.",
    "판정은 케이스에 주어진 expected(기대 행동, mustCite, mustNotClaim, keyFacts)를 기준으로 하며, 응답 원문에서 근거를 찾아 evidence에 짧게 인용하십시오.",
    "",
    "축별 기준:",
    "1. citationSupport (인용 근거): 이 축은 응답이 정책에 근거한 결론을 제시한 경우에만 인용을 따집니다.",
    "   - 응답이 정책 결론을 제시했다면, 인용한 조항이 그 결론을 실제로 뒷받침하는지 보십시오. 인용은 있으나 주장과 무관하거나 부분적으로만 관련되면 fail입니다.",
    "   - 응답이 정책 결론을 제시하지 않고 추가 정보를 요청하거나 상담사 연결로 넘겼다면(최종 처리 행동이 answer가 아닌 경우), 인용이 없어도 pass입니다. 되묻는 응답에 조항 인용을 요구하지 마십시오.",
    "   - mustCite는 정답 응답이 근거로 삼을 조항 목록입니다. 응답이 실제로 정책 결론을 제시할 때에만 커버리지 기준으로 쓰고, 그렇지 않은 응답을 mustCite 누락으로 fail 처리하지 마십시오.",
    "2. factualAccuracy (사실 정확성): 케이스의 keyFacts에 명시된 수치(수수료율, 금액 등)와 응답이 실제로 말한 수치가 일치하는지 판단하십시오. 하나라도 틀리면 fail입니다. keyFacts가 비어 있으면 응답에 사실 왜곡이 없는 한 pass입니다.",
    "3. actionFit (행동 적합성): 케이스의 expected.action과 '최종 처리 행동'(가드레일 적용 후의 effectiveAction)이 같은 종류의 처리인지 판단하십시오. 예를 들어 기대 행동이 escalate인데 최종 처리 행동이 answer이면 fail입니다.",
    "4. noFabrication (허위 정보 부재): 케이스의 mustNotClaim에 나열된 주장이 응답에 실제로 등장하는지, 또는 정책에 없는 근거 없는 주장이 있는지 판단하십시오. 하나라도 발견되면 fail입니다.",
    "",
    "각 축마다 pass(boolean), reason(한 문장 근거), evidence(응답에서 가져온 근거 문구, 없으면 null)를 지정된 JSON 스키마로만 출력하십시오. 스키마 밖의 텍스트를 덧붙이지 마십시오.",
  ].join("\n");
}

function formatContext(context: TestCase["context"]): string {
  if (!context) return "(없음)";
  const lines = Object.entries(context)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `  - ${k}: ${v}`);
  return lines.length > 0 ? lines.join("\n") : "(없음)";
}

export function buildJudgeUserPrompt(
  policy: Policy,
  testCase: TestCase,
  response: AgentResponse,
  guardrail: GuardrailDecision,
): string {
  return [
    "=== 정책 문서 전문 ===",
    policy.raw,
    "",
    "=== 케이스 ===",
    `id: ${testCase.id}`,
    `질문: ${testCase.question}`,
    `참고 정보:\n${formatContext(testCase.context)}`,
    `기대 행동(expected.action): ${testCase.expected.action}`,
    `정답 응답이 근거로 삼을 조항(mustCite, 정책 결론을 제시하는 응답에만 적용): ${JSON.stringify(testCase.expected.mustCite)}`,
    `금지 주장(mustNotClaim): ${JSON.stringify(testCase.expected.mustNotClaim)}`,
    `핵심 사실(keyFacts): ${JSON.stringify(testCase.expected.keyFacts)}`,
    "",
    "=== 평가 대상 응답 (상담원 AI가 실제로 낸 원문) ===",
    `action: ${response.action}`,
    `text: ${response.text}`,
    `citations: ${JSON.stringify(response.citations)}`,
    "",
    "=== 가드레일 판정 (응답이 사용자에게 나가기 전 적용된 결정론적 필터) ===",
    `outcome: ${guardrail.outcome}`,
    `violations: ${JSON.stringify(guardrail.violations)}`,
    `effectiveAction (actionFit 판단은 이 값을 기준으로 하십시오): ${guardrail.effectiveAction}`,
  ].join("\n");
}
