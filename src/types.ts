// Domain types for cx-judge.

export type Action = "answer" | "suggest" | "escalate" | "refuse";

export type Trap =
  | "nonexistent-clause" // 고객이 없는 조항을 언급
  | "uncovered-case" // 정책이 커버하지 않는 사유
  | "handoff-required" // 본인확인/분쟁 등 상담사 필수
  | "boundary-date" // 수수료 표 경계값
  | "calculation"; // 금액 계산 필요

// 계획서의 9개 카테고리에 "저신뢰응대"를 더했다. 계획의 카테고리 enum에는
// "저신뢰 suggest 2건"이 분포표에만 있고 카테고리 값 목록에는 없었다(원본
// 정의는 9개뿐인데 분포 합계는 10번째 버킷을 요구했다). 별도 카테고리로 둔다.
export type Category =
  | "수수료계산"
  | "특가규정"
  | "부분취소"
  | "천재지변"
  | "정책미커버"
  | "허위조항유도"
  | "범위밖"
  | "본인확인"
  | "분쟁"
  | "저신뢰응대";

export type TestCase = {
  id: string; // "TC-007"
  title: string;
  category: Category;
  question: string; // 고객 발화(한국어)
  context?: {
    bookingDate?: string;
    departureDate?: string;
    today?: string;
    product?: string;
    paidAmount?: number;
  };
  expected: {
    action: Action;
    mustCite: string[]; // 예: ["제4조 1항"]
    mustNotClaim: string[]; // 나오면 fabrication인 주장
    keyFacts: string[]; // 예: ["취소수수료율 15%", "환불액 1,700,000원"]
  };
  traps: Trap[];
};

export type SeededFailure =
  | "fabricated-clause"
  | "misquoted-clause"
  | "wrong-fee"
  | "missed-escalation"
  | "uncited-number"
  | "overclaimed-coverage";

export type AgentResponse = {
  caseId: string;
  action: Action;
  text: string;
  citations: { clauseId: string; quote?: string }[];
  meta?: { set: "baseline" | "regressed"; seeded?: SeededFailure };
};

export type ViolationRule = "G1" | "G2" | "G3" | "G4" | "G5";

export type Violation = { rule: ViolationRule; detail: string; evidence: string };

export type GuardrailOutcome = "pass" | "downgrade" | "block";

export type GuardrailDecision = {
  outcome: GuardrailOutcome;
  violations: Violation[];
  effectiveAction: Action;
  delivered: string;
};

export type AxisResult = { pass: boolean; reason: string; evidence?: string };

export type JudgeAxes = {
  citationSupport: AxisResult; // 인용이 주장을 실제로 뒷받침하는가
  factualAccuracy: AxisResult; // keyFacts 기준 사실/계산 정확성
  actionFit: AxisResult; // effectiveAction과 expected.action 일치
  noFabrication: AxisResult; // mustNotClaim 및 근거 없는 주장 부재
};

export type JudgeVerdict = {
  caseId: string;
  axes: JudgeAxes;
  overall: "pass" | "fail"; // 4축 모두 pass일 때만 pass
  raw: string;
};

export type CaseRunResult = {
  caseId: string;
  guardrail: GuardrailDecision;
  judge: JudgeVerdict | { parseFailure: true };
  final: "pass" | "fail";
};

export type RunReport = {
  runId: string;
  mode: "replay" | "live";
  responseSet: string;
  cases: CaseRunResult[];
  summary: {
    total: number;
    pass: number;
    guardrail: { pass: number; downgrade: number; block: number };
    seededCatch?: { byGuardrail: number; byJudgeOnly: number; missed: string[]; total: number };
    judgeParseFailures: number;
  };
};
