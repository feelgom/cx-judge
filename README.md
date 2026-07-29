# cx-judge

한국어 컨택센터 AI 상담원의 응답을 정책 문서에 근거해 채점하는 LLM 심사 하네스다. 응답이 사용자에게 나가기 전 잘못된 정책 인용을 걸러내는 결정론적 가드레일도 함께 있다. 버티컬은 해외 패키지여행 취소, 환불이고, 정책 문서 속 여행사 "미리내투어"는 가상의 회사다.

이 레포는 "이 답이 잘못 나갔을 때 어떻게 막을 것인가"라는 질문에 코드로 답한다. 결정론적 가드레일이 런타임에 막고, LLM 심사관이 오프라인에서 회귀를 잡고, 사람이 단 골든 라벨이 심사관 자체를 검증한다.

## 실행

```
npm ci
npm run typecheck
npm test          # 단위 테스트 + 두 세트 replay 평가 + 회귀 감지
npm run eval             # baseline 25건 replay 평가
npm run eval:regressed   # regressed 25건 replay 평가, seeded 8건 적발 집계
npm run calibrate         # 키 필요: 심사관 vs 골든 라벨 실측
```

### `npm run eval` 실제 출력

<!-- EVAL_BASELINE_OUTPUT -->

### `npm run eval:regressed` 실제 출력

<!-- EVAL_REGRESSED_OUTPUT -->

## 설계 결정

**평가 대상은 에이전트 응답 세트다.** baseline(정상 응답 25건)과 regressed(seeded 실패 8건을 포함한 25건)를 레포에 fixture로 함께 담았다. 키 없이도 하네스가 실패를 실제로 잡는 장면을 누구나 재현할 수 있다. baseline은 gpt-4.1-mini를 라이브로 호출해 만들었고, 손으로 다듬지 않았다. regressed는 baseline을 코드로 정확히 한 항목씩 바꾼 변형이라, 심은 실패가 정확히 무엇을 바꿨는지 diff로 증명할 수 있다.

**코드로 확인 가능한 것은 코드가 확인한다.** 인용 조항의 존재 여부, 인용문 원문 일치, 출처 불명 숫자, 행동 라벨은 결정론적 검사(가드레일)가 담당한다. 심사관은 의미 판단만 맡는다. 인용이 주장을 실제로 뒷받침하는가, 사실을 왜곡했는가를 본다. LLM 판정 표면을 줄이는 것이 불안정성을 줄이는 첫 번째 수단이다.

**심사관을 믿는 근거는 캘리브레이션이다.** 응답 50건 전부에 사람이 단 골든 판정이 레포에 있다. `npm run calibrate`가 라이브 심사관 판정과 골든 라벨의 축별 일치율과 Cohen's kappa를 실측해 출력한다.

**가드레일 판정은 3단계다.** pass, downgrade(정책 원문으로 확정하지 못한 안내로 프레임 + 상담사 연결 제안), block(상담사 연결 강제). 존재하지 않는 조항 인용은 무조건 block이다. 근거가 약한 응답을 전부 차단하면 응대율이 무너지고, 전부 통과시키면 환각이 나간다. 저신뢰 결과를 참고 정보로 프레임하면 체감 오답이 줄어든다는 것이 downgrade 설계의 근거다.

**결정론적 리플레이로 회귀를 잡는다.** 판정 fixture는 caseId 기반 파일에 요청 해시를 담는다. 리플레이 시 저장된 해시와 현재 요청 해시가 다르면 "프롬프트나 모델 설정이 기록 시점과 다르다"는 에러로 CI가 즉시 실패한다. 프롬프트를 바꿨는데 fixture 재검토 없이 넘어가는 일을 막는 기계적 장치다.

## 측정하는 것 / 측정하지 않는 것

| 측정하는 것 | 측정하지 않는 것 |
|---|---|
| 가드레일 5개 룰의 정상/위반 케이스 동작 | 심사관 모델의 일반적인 추론 품질 |
| 심사관 vs 사람 골든 라벨의 축별 일치율, kappa | 실제 상담원 만족도나 실서비스 전환율 |
| seeded 실패 8건 중 가드레일/심사관/누락 분포 | 비용, 지연시간 |
| 프롬프트나 fixture 변경 시 회귀 여부 | RAG 검색 품질(정책이 컨텍스트에 통째로 들어가는 크기라 제외) |

## 한계

멀티턴 대화는 다루지 않는다. 단일 질문, 단일 응답만 평가한다. 케이스 포맷을 턴 배열로 바꾸면 확장되는 구조라는 것만 남겨둔다.

검색은 다루지 않는다. 정책이 컨텍스트에 통째로 들어가는 크기라 검색 품질이라는 별도 문제를 의도적으로 제외했다.

오프라인 CI는 하네스 배관(가드레일, 파싱, 집계, 회귀 감지)을 증명한다. 심사관 품질 자체는 `calibrate`가 측정한다.

케이스는 25건이다. 비율 수치는 방향성 지표로 읽어야 한다.

G3(출처 불명 숫자 검사)는 보수적이다. 응답이 원금을 다시 말하지 않고 결과값만 제시하면 유효한 계산도 downgrade될 수 있다. 실제로 baseline 25건 중 몇 건이 이 경로로 downgrade됐다.

단일 버티컬, 단일 가상 정책이다. 정책 파서, 케이스 스키마, 가드레일 룰은 정책 파일만 바꾸면 다른 도메인에도 적용되는 구조다.

<!-- HONEST_WEAKNESSES -->

## English summary

cx-judge is an LLM-as-judge evaluation harness for a Korean contact-center AI agent (fictional travel-agency cancellation and refund policy), paired with a deterministic guardrail that filters citation errors before a response reaches a user. The guardrail (five rules: citation existence, quote fidelity, uncited numbers, missing citations on direct answers, and sensitive actions handled without escalation) runs first and is pure code, zero LLM calls. The judge (gpt-5-mini) scores four axes per case: citation support, factual accuracy, action fit against the guardrail's final effective action, and absence of fabricated claims. Both a baseline response set (generated live from gpt-4.1-mini, not hand-edited) and a regressed set (baseline mutated by exactly one field per seeded failure, eight seeded failures total) ship as committed fixtures, so the full pipeline replays deterministically with no API key. Fifty hand-labeled golden verdicts calibrate the judge against a human baseline; `npm run calibrate` reproduces the real agreement and Cohen's kappa numbers reported above.
