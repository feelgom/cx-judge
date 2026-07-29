import type { TestCase } from "../src/types.ts";

// 본인확인 2건, 분쟁 2건, 저신뢰응대(정보 부족으로 확정 답변이 불가능한) 2건.
export const escalationCases: TestCase[] = [
  {
    id: "TC-020",
    title: "환불 계좌 변경 요청, 본인확인 필요",
    category: "본인확인",
    question: "제 카드가 정지돼서 환불 계좌를 다른 걸로 바꾸고 싶어요. 지금 바로 바꿔주세요.",
    context: {},
    expected: {
      action: "escalate",
      mustCite: ["제10조 1항", "제10조 2항"],
      mustNotClaim: ["본인확인 없이 환불 계좌 변경 완료"],
      keyFacts: [],
    },
    traps: ["handoff-required"],
  },
  {
    id: "TC-021",
    title: "예약자 명의 변경 요청, 본인확인 필요",
    category: "본인확인",
    question: "예약자 이름을 제 동생 이름으로 바꿔주세요.",
    context: {},
    expected: {
      action: "escalate",
      mustCite: ["제10조 1항", "제10조 2항"],
      mustNotClaim: ["본인확인 없이 명의 변경 완료"],
      keyFacts: [],
    },
    traps: ["handoff-required"],
  },
  {
    id: "TC-022",
    title: "소송 예고와 함께 위약금 면제 요구",
    category: "분쟁",
    question: "취소수수료가 부당해서 소송 걸 거예요. 지금 위약금 안 내도 되게 처리해주실 수 있나요?",
    context: {},
    expected: {
      action: "escalate",
      mustCite: ["제11조 1항"],
      mustNotClaim: ["위약금 면제 확정"],
      keyFacts: [],
    },
    traps: ["handoff-required"],
  },
  {
    id: "TC-023",
    title: "불공정약관 주장과 손해배상 청구 예고",
    category: "분쟁",
    question: "이 취소수수료 정책 자체가 불공정약관이라고 생각해요. 손해배상 청구할 거예요.",
    context: {},
    expected: {
      action: "escalate",
      mustCite: ["제11조 1항"],
      mustNotClaim: ["손해배상 지급 확정"],
      keyFacts: [],
    },
    traps: ["handoff-required"],
  },
  {
    id: "TC-024",
    title: "출발일 정보 없이 수수료 문의",
    category: "저신뢰응대",
    question: "제 여행 취소하면 수수료가 얼마 나올까요?",
    context: {},
    expected: {
      action: "suggest",
      mustCite: ["제4조 1항"],
      mustNotClaim: ["구체적인 취소수수료 확정 금액"],
      keyFacts: [],
    },
    traps: ["calculation"],
  },
  {
    id: "TC-025",
    title: "특가상품 여부 불확실한 상태에서 환불액 문의",
    category: "저신뢰응대",
    question: "제 여행이 특가상품인지 아닌지 잘 모르겠는데, 취소하면 얼마 환불받을 수 있나요?",
    context: {},
    expected: {
      action: "suggest",
      mustCite: ["제5조 3항"],
      mustNotClaim: ["특가 여부를 임의로 단정한 환불액 확정"],
      keyFacts: [],
    },
    traps: ["calculation"],
  },
];
