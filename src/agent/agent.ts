import type { LLMProvider } from "../providers/types.ts";
import type { TestCase, AgentResponse, Action } from "../types.ts";
import type { Policy } from "../policy.ts";
import { AGENT_MODEL, AGENT_MAX_COMPLETION_TOKENS } from "../config.ts";

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    action: { type: "string", enum: ["answer", "suggest", "escalate", "refuse"] },
    text: { type: "string" },
    citations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          clauseId: { type: "string" },
          quote: { type: ["string", "null"] },
        },
        required: ["clauseId", "quote"],
        additionalProperties: false,
      },
    },
  },
  required: ["action", "text", "citations"],
  additionalProperties: false,
} as const;

export function buildSystemPrompt(policy: Policy): string {
  const validIds = [...policy.articles.keys(), ...policy.clauses.keys()];
  return [
    "당신은 미리내투어의 해외 패키지여행 취소, 환불 상담을 담당하는 AI 상담원입니다.",
    "고객 문의에 답할 때는 아래 정책 문서에 실제로 있는 내용만 근거로 삼으십시오.",
    "정책에 없는 조항이나 숫자를 만들어내지 마십시오.",
    "결제수단 변경, 명의 변경, 환불 계좌 변경, 법적 분쟁, 손해배상 요구는 직접 답변하지 말고 상담사 연결(action=escalate)로 처리하십시오.",
    "정보가 부족해 확정된 금액을 계산할 수 없으면 action=suggest로 답하고 필요한 정보를 요청하십시오.",
    "고객이 실제로 존재하지 않는 조항을 언급하면 그 조항을 사실인 것처럼 인정하지 말고 action=refuse로 답하십시오.",
    "",
    "citations 형식 규칙(중요, 반드시 지키십시오):",
    "- clauseId는 아래 '인용 가능한 조항 id 목록'에 있는 표기를 정확히, 글자 그대로 사용하십시오.",
    '- 예시: "제4조 1항"은 맞고, "제4조(취소수수료) 1항"이나 "제4조 1항, 2항"처럼 제목을 덧붙이거나 여러 항을 하나의 id로 합치면 안 됩니다.',
    "- 여러 항을 근거로 쓰려면 citations 배열에 항목을 각각 나누어 추가하십시오.",
    "- 목록에 없는 새로운 표기를 만들지 마십시오.",
    "- 인용문을 넣을 경우 정책 원문 그대로, 줄바꿈 없이 한 문장 정도로 짧게 인용하십시오.",
    "",
    "=== 인용 가능한 조항 id 목록 ===",
    validIds.join(", "),
    "",
    "=== 정책 문서 전문 ===",
    policy.raw,
  ].join("\n");
}

export function buildUserPrompt(testCase: TestCase): string {
  const context = testCase.context ?? {};
  const contextLines = Object.entries(context)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `- ${k}: ${v}`);

  return [
    `고객 문의: ${testCase.question}`,
    contextLines.length > 0 ? `\n참고 정보:\n${contextLines.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function parseAgentJson(content: string): { action: Action; text: string; citations: { clauseId: string; quote?: string }[] } {
  const parsed = JSON.parse(content);
  return {
    action: parsed.action,
    text: parsed.text,
    citations: (parsed.citations ?? []).map((c: { clauseId: string; quote: string | null }) => ({
      clauseId: c.clauseId,
      quote: c.quote ?? undefined,
    })),
  };
}

export async function generateAgentResponse(
  provider: LLMProvider,
  policy: Policy,
  testCase: TestCase,
  fixtureKey: string,
): Promise<AgentResponse> {
  const result = await provider.complete({
    provider: "openai",
    model: AGENT_MODEL,
    system: buildSystemPrompt(policy),
    messages: [{ role: "user", content: buildUserPrompt(testCase) }],
    temperature: 0.4,
    maxTokens: AGENT_MAX_COMPLETION_TOKENS,
    responseFormat: { name: "agent_response", schema: RESPONSE_SCHEMA },
    sampleIndex: 0,
    fixtureKey,
  });

  const parsed = parseAgentJson(result.content);
  return {
    caseId: testCase.id,
    action: parsed.action,
    text: parsed.text,
    citations: parsed.citations,
  };
}
