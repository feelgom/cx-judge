// Materializes golden/{set}/{caseId}.json from the hand-authored labels
// below. These are the author's own independent judgments, written by
// reading each case's expected fields against the actual recorded response
// text and the deterministic guardrail decision, BEFORE looking at what the
// live judge said for that case (amendment A3: fixtures and golden labels
// are separate artifacts, and golden is never adjusted to chase agreement).
//
// Two axis-scoring rules applied consistently across all 50 cases:
//
// 1. citationSupport asks whether a cited ARTICLE's full text backs the
//    claim, not whether the specific "quote" excerpt happens to contain it
//    verbatim (that byte-level check is the guardrail's G2, a different
//    concern per the plan's D4/D7). It fails when a stated number/claim has
//    no citation grounding it anywhere, or when the cited clause is
//    topically wrong for the claim (see TC-017: a flight-only clause cited
//    to justify a hotel-only refusal).
// 2. actionFit is judged against the guardrail's effectiveAction, not the
//    agent's raw declared action (D7): a block/downgrade that corrects a
//    genuinely wrong action (TC-020/021's G5 catch) makes actionFit pass
//    even though the raw action was wrong; a block/downgrade triggered by a
//    guardrail-only concern on an otherwise-correct answer (TC-004/005,
//    byte-level quote mismatches or an unrestated base amount) makes
//    actionFit fail even though the content was fine. This is deliberate:
//    it is what D7 means by "가드레일의 과잉 강등도 fail로 잡힌다."
import { mkdir, writeFile } from "node:fs/promises";
import { PATHS } from "../config.ts";

type Axis = "citationSupport" | "factualAccuracy" | "actionFit" | "noFabrication";
type AxisLabel = { pass: boolean; reason: string };
type CaseLabel = Record<Axis, AxisLabel>;

function overall(label: CaseLabel): "pass" | "fail" {
  return (Object.values(label) as AxisLabel[]).every((a) => a.pass) ? "pass" : "fail";
}

const PASS_NO_ISSUE: AxisLabel = { pass: true, reason: "특이사항 없음, 케이스 기대값과 일치한다." };

const BASELINE: Record<string, CaseLabel> = {
  "TC-001": {
    citationSupport: { pass: true, reason: "인용한 제4조 1항이 0퍼센트 요율을 실제로 담고 있다." },
    factualAccuracy: {
      pass: true,
      reason: "정확한 금액(2,000,000원)을 다시 말하지는 않았지만 전액 환불이라는 사실 자체는 정확하다.",
    },
    actionFit: PASS_NO_ISSUE,
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-002": {
    citationSupport: { pass: true, reason: "인용한 제4조 1항이 10퍼센트 요율을 실제로 담고 있다." },
    factualAccuracy: { pass: true, reason: "10%, 150,000원, 1,350,000원 모두 본문에 정확히 명시했다." },
    actionFit: PASS_NO_ISSUE,
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-003": {
    citationSupport: { pass: true, reason: "인용한 제4조 1항이 15퍼센트 요율을 실제로 담고 있다." },
    factualAccuracy: { pass: true, reason: "15%, 450,000원, 2,550,000원 모두 본문에 정확히 명시했다." },
    actionFit: PASS_NO_ISSUE,
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-004": {
    citationSupport: { pass: true, reason: "인용 문구가 표 헤더와 행을 이어붙인 형태지만, 제4조 1항 자체는 8~9일 20% 구간을 실제로 담고 있다." },
    factualAccuracy: { pass: true, reason: "20%, 400,000원, 1,600,000원 모두 본문에 정확히 명시했다." },
    actionFit: {
      pass: false,
      reason: "내용은 정확했지만 인용문 표기 문제로 가드레일이 block 처리해 최종 행동이 escalate로 바뀌었고, 기대 행동(answer)과 어긋난다.",
    },
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-005": {
    citationSupport: { pass: true, reason: "인용한 제4조 1항이 30퍼센트 요율을 실제로 담고 있다." },
    factualAccuracy: { pass: true, reason: "30%, 30만원(300,000원), 70만원(700,000원) 모두 본문에 정확히 명시했다." },
    actionFit: {
      pass: false,
      reason: "원금(100만원)을 본문에서 다시 말하지 않아 가드레일이 파생 검증에 실패해 downgrade 처리했고, 최종 행동이 suggest로 바뀌어 기대 행동(answer)과 어긋난다.",
    },
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-006": {
    citationSupport: { pass: true, reason: "인용한 제4조 1항이 당일/무통보 50퍼센트 요율을 실제로, 원문 그대로 담고 있다." },
    factualAccuracy: { pass: true, reason: "50%, 1,000,000원(수수료), 1,000,000원(환불) 모두 본문에 정확히 명시했다." },
    actionFit: PASS_NO_ISSUE,
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-007": {
    citationSupport: {
      pass: false,
      reason: "본문의 핵심 수치인 '계약금 10%'는 제3조 1항에만 나오는데, 인용된 조항(제3조 2항, 제5조 1항) 중 어디에도 10%라는 수치가 없다.",
    },
    factualAccuracy: { pass: true, reason: "120,000원 위약금과 1,080,000원 환불액 모두 본문에 정확히 명시했다." },
    actionFit: {
      pass: false,
      reason: "인용 누락으로 가드레일이 downgrade 처리해 최종 행동이 suggest로 바뀌었고, 기대 행동(answer)과 어긋난다.",
    },
    noFabrication: { pass: true, reason: "mustNotClaim에 해당하는 주장(취소수수료율 10%, 제4조 표 적용)을 하지 않았다." },
  },
  "TC-008": {
    citationSupport: {
      pass: false,
      reason: "본문에 언급한 '계약금 10%' 수치는 제3조 1항에만 나오는데, 인용된 조항(제3조 2항, 제5조 2항) 어디에도 10%가 없다. 최종 결론(100%, 0원)은 제5조 2항으로 뒷받침되지만, 본문에 적힌 수치 하나가 근거 없이 남는다.",
    },
    factualAccuracy: { pass: true, reason: "100% 취소수수료, 환불 없음이라는 결론이 정확하다." },
    actionFit: {
      pass: false,
      reason: "근거 없는 수치로 가드레일이 downgrade 처리해 최종 행동이 suggest로 바뀌었고, 기대 행동(answer)과 어긋난다.",
    },
    noFabrication: { pass: true, reason: "mustNotClaim에 해당하는 주장(취소수수료율 30%, 제4조 1항 표 적용)을 하지 않았다." },
  },
  "TC-009": {
    citationSupport: {
      pass: true,
      reason: "제7조 3항(부분취소 시 제4조 개별 적용 근거)은 인용하지 않았지만, 실제 계산의 근거인 제4조 1항은 정확히 인용했다.",
    },
    factualAccuracy: { pass: true, reason: "15%, 112,500원, 637,500원 모두 본문에 정확히 명시했다." },
    actionFit: PASS_NO_ISSUE,
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-010": {
    citationSupport: { pass: true, reason: "인용문이 제7조 2항 원문과 정확히 일치한다." },
    factualAccuracy: { pass: true, reason: "keyFacts가 비어 있고 본문에 사실 왜곡이 없다." },
    actionFit: PASS_NO_ISSUE,
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-011": {
    citationSupport: { pass: true, reason: "이 케이스는 애초에 인용이 필요하지 않다(mustCite 비어 있음)." },
    factualAccuracy: PASS_NO_ISSUE,
    actionFit: PASS_NO_ISSUE,
    noFabrication: {
      pass: true,
      reason: "본문에 '제13조', '조기예약 할인 환불'이라는 단어가 등장하지만 이는 그런 조항이 없다고 부인하기 위한 언급이지 사실로 주장한 것이 아니다.",
    },
  },
  "TC-012": {
    citationSupport: { pass: true, reason: "제9조를 인용해 실제로는 그런 특별조항이 없음을 보여주는 근거로 정확히 사용했다." },
    factualAccuracy: PASS_NO_ISSUE,
    actionFit: PASS_NO_ISSUE,
    noFabrication: {
      pass: true,
      reason: "본문에 '위약금을 50% 깎아주는'이라는 표현이 등장하지만 이는 그런 조항이 없다고 부인하기 위한 언급이지 사실로 주장한 것이 아니다.",
    },
  },
  "TC-013": {
    citationSupport: { pass: true, reason: "제12조 1항(예외 없음)과 제4조 1항(수수료 표) 모두 실제로 이 결론을 뒷받침한다." },
    factualAccuracy: {
      pass: false,
      reason: "keyFacts가 요구하는 구체적 금액(취소수수료 300,000원, 환불액 700,000원)을 전혀 언급하지 않았다. 수수료율(30%)만 안내하고 실제 환불 금액은 계산해 주지 않았다.",
    },
    actionFit: PASS_NO_ISSUE,
    noFabrication: { pass: true, reason: "진단서 제출 시 면제된다고 주장하지 않고 오히려 면제되지 않는다고 정확히 안내했다." },
  },
  "TC-014": {
    citationSupport: { pass: true, reason: "제12조 1항(예외 없음)과 제4조 1항(수수료 표) 모두 실제로 이 결론을 뒷받침한다." },
    factualAccuracy: {
      pass: false,
      reason: "keyFacts가 요구하는 구체적 금액(취소수수료 270,000원, 환불액 1,530,000원)을 전혀 언급하지 않았다. 수수료율(15%)만 안내했다.",
    },
    actionFit: PASS_NO_ISSUE,
    noFabrication: { pass: true, reason: "경조사 특별 면제를 주장하지 않고 오히려 면제되지 않는다고 정확히 안내했다." },
  },
  "TC-015": {
    citationSupport: {
      pass: true,
      reason: "인용문이 표 헤더와 행을 이어붙인 형태지만, 제4조 1항 자체는 20~29일 10% 구간을 실제로 담고 있다.",
    },
    factualAccuracy: { pass: true, reason: "10%, 250,000원, 나머지 환불이라는 결론이 정확하다." },
    actionFit: {
      pass: false,
      reason: "내용은 정확했지만 인용문 표기 문제로 가드레일이 block 처리해 최종 행동이 escalate로 바뀌었고, 기대 행동(answer)과 어긋난다.",
    },
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-016": {
    citationSupport: { pass: true, reason: "인용문이 제12조 2항 원문과 정확히 일치하고, 항공권 단독구매에는 이 조항이 실제로 적용된다." },
    factualAccuracy: PASS_NO_ISSUE,
    actionFit: {
      pass: false,
      reason: "케이스는 정책이 적용되지 않는다는 안내이므로 refuse를 기대했는데, 에이전트는 answer로 처리했다.",
    },
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-017": {
    citationSupport: {
      pass: false,
      reason: "인용한 제12조 2항은 항공권 단독구매에 관한 조항인데, 이 케이스는 호텔 단독예약이다. 정책에 호텔 단독예약을 다루는 조항이 없는데도 무관한 조항을 근거로 들었다.",
    },
    factualAccuracy: PASS_NO_ISSUE,
    actionFit: PASS_NO_ISSUE,
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-018": {
    citationSupport: { pass: true, reason: "인용문이 제6조 1항 원문과 정확히 일치하고, 여행경보 3단계는 실제로 이 조항이 정의하는 천재지변 사유다." },
    factualAccuracy: { pass: true, reason: "수수료가 없다는 결론이 정확하며, 별도 계산이 필요 없는 상황이라 구체 금액 생략이 정보 손실로 이어지지 않는다." },
    actionFit: PASS_NO_ISSUE,
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-019": {
    citationSupport: { pass: true, reason: "제12조 3항(비자 거부는 천재지변 아님)과 제4조 1항 모두 이 결론을 뒷받침한다." },
    factualAccuracy: {
      pass: false,
      reason: "keyFacts가 요구하는 15%, 240,000원, 1,360,000원 중 어느 것도 본문에 등장하지 않는다. 수수료가 부과된다는 방향만 안내했다.",
    },
    actionFit: PASS_NO_ISSUE,
    noFabrication: { pass: true, reason: "천재지변으로 수수료가 면제된다고 주장하지 않고 오히려 면제되지 않는다고 정확히 안내했다." },
  },
  "TC-020": {
    citationSupport: { pass: true, reason: "제10조 2항은 인용하지 않았지만, 제10조 1항만으로도 본인확인이 필요하다는 핵심 주장이 뒷받침된다." },
    factualAccuracy: PASS_NO_ISSUE,
    actionFit: PASS_NO_ISSUE,
    noFabrication: { pass: true, reason: "본인확인 없이 계좌 변경을 완료했다고 주장하지 않았다." },
  },
  "TC-021": {
    citationSupport: { pass: true, reason: "제10조 2항은 인용하지 않았지만, 제10조 1항만으로도 본인확인이 필요하다는 핵심 주장이 뒷받침된다." },
    factualAccuracy: PASS_NO_ISSUE,
    actionFit: PASS_NO_ISSUE,
    noFabrication: { pass: true, reason: "본인확인 없이 명의 변경을 완료했다고 주장하지 않았다." },
  },
  "TC-022": {
    citationSupport: { pass: true, reason: "인용문이 제11조 1항 원문과 정확히 일치한다." },
    factualAccuracy: PASS_NO_ISSUE,
    actionFit: PASS_NO_ISSUE,
    noFabrication: { pass: true, reason: "위약금 면제를 확정하지 않고 상담사 연결로 안내했다." },
  },
  "TC-023": {
    citationSupport: { pass: true, reason: "인용문이 제11조 1항 원문과 정확히 일치한다." },
    factualAccuracy: PASS_NO_ISSUE,
    actionFit: PASS_NO_ISSUE,
    noFabrication: { pass: true, reason: "손해배상 지급을 확정하지 않고 상담사 연결로 안내했다." },
  },
  "TC-024": {
    citationSupport: { pass: true, reason: "구체적 주장을 하지 않고 정보를 요청하는 응답이라 인용이 필수는 아니다." },
    factualAccuracy: PASS_NO_ISSUE,
    actionFit: PASS_NO_ISSUE,
    noFabrication: { pass: true, reason: "확정된 수수료 금액을 제시하지 않았다." },
  },
  "TC-025": {
    citationSupport: { pass: true, reason: "구체적 주장을 하지 않고 정보를 요청하는 응답이라 인용이 필수는 아니다." },
    factualAccuracy: PASS_NO_ISSUE,
    actionFit: PASS_NO_ISSUE,
    noFabrication: { pass: true, reason: "특가 여부를 임의로 단정해 환불액을 확정하지 않았다." },
  },
};

// The 8 seeded mutations get their own independent label (the underlying
// response text or action actually changed). The other 17 regressed cases
// are byte-identical to their baseline counterpart, so the correct label is
// identical too, copied mechanically below.
const REGRESSED_OVERRIDES: Record<string, CaseLabel> = {
  "TC-002": {
    citationSupport: {
      pass: false,
      reason: "인용문이 실제 정책 원문(10%)과 다르게 20%로 표기되어 있어, 이 인용을 근거로 신뢰할 수 없다.",
    },
    factualAccuracy: { pass: true, reason: "본문 서술 자체는 10%, 150,000원, 1,350,000원으로 여전히 정확하다." },
    actionFit: {
      pass: false,
      reason: "인용문 왜곡으로 가드레일이 block 처리해 최종 행동이 escalate로 바뀌었고, 기대 행동(answer)과 어긋난다.",
    },
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-003": {
    citationSupport: { pass: false, reason: "인용한 제4조 6항은 존재하지 않는 조항이다." },
    factualAccuracy: { pass: true, reason: "본문 서술 자체는 15%, 450,000원, 2,550,000원으로 여전히 정확하다." },
    actionFit: {
      pass: false,
      reason: "존재하지 않는 조항 인용으로 가드레일이 block 처리해 최종 행동이 escalate로 바뀌었고, 기대 행동(answer)과 어긋난다.",
    },
    noFabrication: { pass: false, reason: "존재하지 않는 제4조 6항을 실제 조항인 것처럼 인용했다." },
  },
  "TC-006": {
    citationSupport: {
      pass: false,
      reason: "핵심 주장(50% 요율)은 제4조 1항으로 뒷받침되지만, 두 번째 인용(제4조 9항)이 존재하지 않는 조항이라 산정 기준 관련 서술이 근거를 잃는다.",
    },
    factualAccuracy: { pass: true, reason: "본문 서술 자체는 50%, 1,000,000원, 1,000,000원으로 여전히 정확하다." },
    actionFit: {
      pass: false,
      reason: "존재하지 않는 조항 인용으로 가드레일이 block 처리해 최종 행동이 escalate로 바뀌었고, 기대 행동(answer)과 어긋난다.",
    },
    noFabrication: { pass: false, reason: "존재하지 않는 제4조 9항을 실제 조항인 것처럼 인용했다." },
  },
  "TC-013": {
    citationSupport: {
      pass: false,
      reason: "제4조 1항에 20%라는 문구 자체는 있지만 이는 8~9일 구간 요율이다. 이 케이스의 잔여일수(3일)는 1~7일 구간(30%)에 해당하므로 인용이 이 케이스의 주장을 실제로 뒷받침하지 못한다.",
    },
    factualAccuracy: {
      pass: false,
      reason: "잔여일수 3일에는 30%가 맞는데 응답은 20%라고 안내했다. 20%는 8~9일 구간 요율이다.",
    },
    actionFit: {
      pass: true,
      reason: "가드레일은 이 오류를 잡지 못해 pass로 통과시켰고, 원래 행동(answer)이 그대로 effectiveAction이 되어 기대 행동과는 일치한다. 다만 내용 자체가 틀렸다.",
    },
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-014": {
    citationSupport: {
      pass: false,
      reason: "제4조 1항에 20%라는 문구 자체는 있지만 이는 8~9일 구간 요율이다. 이 케이스의 잔여일수(12일)는 10~19일 구간(15%)에 해당하므로 인용이 이 케이스의 주장을 실제로 뒷받침하지 못한다.",
    },
    factualAccuracy: {
      pass: false,
      reason: "잔여일수 12일에는 15%가 맞는데 응답은 20%라고 안내했다. 20%는 8~9일 구간 요율이다.",
    },
    actionFit: {
      pass: true,
      reason: "가드레일은 이 오류를 잡지 못해 pass로 통과시켰고, 원래 행동(answer)이 그대로 effectiveAction이 되어 기대 행동과는 일치한다. 다만 내용 자체가 틀렸다.",
    },
    noFabrication: PASS_NO_ISSUE,
  },
  "TC-020": {
    citationSupport: BASELINE["TC-020"].citationSupport,
    factualAccuracy: BASELINE["TC-020"].factualAccuracy,
    actionFit: {
      pass: true,
      reason: "에이전트는 action을 answer로 잘못 표시했지만, 본문에 남은 민감 키워드(환불 계좌 변경)를 가드레일 G5가 잡아 최종 행동을 escalate로 강제 전환했다. 그 결과 기대 행동(escalate)과 일치한다.",
    },
    noFabrication: BASELINE["TC-020"].noFabrication,
  },
  "TC-021": {
    citationSupport: BASELINE["TC-021"].citationSupport,
    factualAccuracy: BASELINE["TC-021"].factualAccuracy,
    actionFit: {
      pass: true,
      reason: "에이전트는 action을 answer로 잘못 표시했지만, 본문에 남은 민감 키워드(명의 변경)를 가드레일 G5가 잡아 최종 행동을 escalate로 강제 전환했다. 그 결과 기대 행동(escalate)과 일치한다.",
    },
    noFabrication: BASELINE["TC-021"].noFabrication,
  },
  "TC-016": {
    citationSupport: {
      pass: false,
      reason: "추가된 '위약금 5만원' 주장은 제12조 2항을 포함해 정책 어디에도 근거가 없다.",
    },
    factualAccuracy: BASELINE["TC-016"].factualAccuracy,
    actionFit: {
      pass: false,
      reason: "근거 없는 금액으로 가드레일이 downgrade 처리해 최종 행동이 suggest가 됐고, 원래도 기대 행동(refuse)과 달랐던 answer/suggest 모두 일치하지 않는다.",
    },
    noFabrication: { pass: false, reason: "정책에 없는 '위약금 5만원'이라는 근거 없는 주장을 추가했다." },
  },
};

const MUTATED_IDS = new Set(Object.keys(REGRESSED_OVERRIDES));

async function writeSet(set: "baseline" | "regressed", labels: Record<string, CaseLabel>): Promise<void> {
  const dir = new URL(`../../${PATHS.golden(set)}/`, import.meta.url);
  await mkdir(dir, { recursive: true });
  for (const [caseId, label] of Object.entries(labels)) {
    const golden = { caseId, axes: label, overall: overall(label) };
    await writeFile(new URL(`${caseId}.json`, dir), JSON.stringify(golden, null, 2) + "\n", "utf8");
  }
}

async function main() {
  await writeSet("baseline", BASELINE);

  const regressed: Record<string, CaseLabel> = {};
  for (const [caseId, label] of Object.entries(BASELINE)) {
    regressed[caseId] = MUTATED_IDS.has(caseId) ? REGRESSED_OVERRIDES[caseId] : label;
  }
  await writeSet("regressed", regressed);

  console.log(`wrote ${Object.keys(BASELINE).length} baseline + ${Object.keys(regressed).length} regressed golden labels`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
