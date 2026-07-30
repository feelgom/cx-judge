# cx-judge

한국어 컨택센터 AI 상담원의 응답을 정책 문서에 근거해 채점하는 LLM 심사 하네스다. 응답이 사용자에게 나가기 전 잘못된 정책 인용을 걸러내는 결정론적 가드레일도 함께 있다. 버티컬은 해외 패키지여행 취소, 환불이고, 정책 문서 속 여행사 "미리내투어"는 가상의 회사다.

이 레포는 "이 답이 잘못 나갔을 때 어떻게 막을 것인가"라는 질문에 코드로 답한다. 결정론적 가드레일이 런타임에 막고, LLM 심사관이 오프라인에서 회귀를 잡고, 사람이 단 골든 라벨이 심사관 자체를 검증한다.

## 실행

```
npm ci
npm run typecheck
npm test              # 단위 테스트 + 두 세트 replay 평가 + 회귀 감지
npm run eval           # baseline 25건 replay 평가
npm run eval:regressed # regressed 25건 replay 평가, seeded 8건 적발 집계
npm run agreement       # 키 불필요: 커밋된 fixture로 심사관 vs 골든 라벨 일치율
npm run calibrate       # 키 필요: 라이브 3-샘플 재측정
```

### `npm run eval` 실제 출력

```
case     guardrail  judge      final
-------------------------------------
TC-001   pass       pass       pass
TC-004   block      fail       fail
TC-005   downgrade  fail       fail
TC-009   pass       fail       fail
TC-012   downgrade  fail       fail
TC-015   block      fail       fail
TC-024   pass       pass       pass
...                                    (25행 전체는 커맨드를 돌리면 나온다)

set=baseline mode=replay
total=25 pass=10 fail=15
guardrail: pass=19 downgrade=4 block=2
judge parse failures: 0
```

baseline은 라이브 gpt-4.1-mini 응답을 손대지 않고 그대로 담았다. 가드레일은 19건을 그대로 통과시켰고, 4건은 downgrade, 2건은 block했다. 심사관은 그중에서도 더 많은 결함을 찾아 최종 10/25만 pass다. 가드레일과 심사관이 서로 다른 것을 본다는 뜻이다. 가드레일은 인용 형식과 출처를, 심사관은 keyFacts 완전성과 인용의 의미적 타당성을 본다.

### `npm run eval:regressed` 실제 출력

```
set=regressed mode=replay
total=25 pass=6 fail=19
guardrail: pass=13 downgrade=5 block=7

seeded failures: 8
  caught by guardrail (block/downgrade before the judge ever ran): 6
  caught only by the judge (guardrail passed, judge failed it):    2
  missed (guardrail passed, judge also passed):                    0
```

심은 실패 8건 중 6건(fabricated-clause 2, misquoted-clause 1, missed-escalation 2, uncited-number 1)은 가드레일이 심사관보다 먼저 막았다. 나머지 2건(wrong-fee 2)은 가드레일을 그대로 통과했다. 인용한 조항 자체는 실제 조항이고 인용문도 정확한데, 이 케이스의 잔여일수에는 맞지 않는 요율(예: 3일 남았는데 20%를 안내, 정답은 30%)을 말한 경우다. 가드레일은 날짜 계산을 하지 않으므로 원천적으로 못 잡고, 심사관이 keyFacts와 대조해 잡았다. 놓친 케이스는 0건이다.

### `npm run agreement` 실제 출력 (커밋된 fixture 기준, 키 불필요)

```
axis                agreement   kappa
citationSupport       74.0%    0.376
factualAccuracy       92.0%    0.669
actionFit            100.0%    1.000
noFabrication         96.0%    0.730

overall verdict agreement: 74.0% (kappa=0.495)
```

`npm run calibrate`는 같은 계산을 라이브 모델로 케이스당 3샘플 뽑아 다수결한다. 축별 일치율과 kappa에 더해 `sample-disagreement`(같은 케이스의 3샘플이 만장일치가 아니었던 비율, 심사관의 자체 불안정성)를 함께 낸다. 실행마다 숫자가 달라지므로 아래 "3회 실행" 표에 세 번의 결과를 나란히 실었다.

## 이 숫자를 어떻게 읽는가

숫자를 그대로 싣는 이유는 하나다. 심사관은 이 숫자만큼만 신뢰받는다.

기준으로 삼을 값은 키 없이 도는 `agreement`다. 커밋된 fixture를 읽으므로 누가 언제 돌려도 같은 값이 나온다. `calibrate`는 라이브 호출이라 실행마다 흔들린다(아래 3회 실행 표 참고). 케이스당 3샘플 다수결이 단일 샘플보다 안정적이긴 하지만, 실행 간 변동이 그 이득을 상당 부분 잡아먹는다.

축별로 보면 `actionFit`은 세 번 모두 kappa 1.000으로 완전히 고정이다. `factualAccuracy`와 `noFabrication`은 kappa 0.64에서 0.83 구간에 있어 게이트로 쓸 만하다. `citationSupport`는 kappa 0.376에서 0.545로 가장 낮고 실행 간 폭도 가장 크다. **이 축의 판정만으로 통과와 실패를 가르지 않는다.**

### 캘리브레이션이 심사관 rubric의 결함을 찾은 기록

첫 측정에서 `citationSupport`만 주저앉아(76.0퍼센트, kappa 0.464) fixture를 직접 읽었다. `action=suggest`로 "출발일을 알려주시겠습니까"라고 되묻는 응답에 심사관이 조항 인용이 없다며 fail을 주고 있었다. 되묻는 응답에 정책 인용을 요구하는 것은 잘못된 기준이다.

rubric을 고쳤다. 정책 결론을 제시한 응답만 인용을 따지고, 추가 정보를 요청하거나 상담사로 넘긴 응답은 인용이 없어도 통과시킨다. `mustCite`는 실제로 답변하는 응답에만 커버리지 기준으로 쓴다.

겨냥한 4건(두 세트의 TC-024, TC-025)은 전부 사람 라벨과 일치하게 됐다. 이건 커밋된 fixture에서 직접 확인되는 결정론적 결과다.

**총계로는 이 수정의 효과가 보이지 않는다.** `calibrate`를 세 번 돌린 결과다. 2회차와 3회차는 코드가 완전히 같다.

| calibrate 실행 | citationSupport | factualAccuracy | actionFit | noFabrication | overall |
|---|---|---|---|---|---|
| rubric 수정 전 | 76.0% / 0.464 | 96.0% / 0.834 | 100% / 1.000 | 96.0% / 0.730 | 74.0% / 0.498 |
| 수정 후 1회차 | 82.0% / 0.545 | 94.0% / 0.735 | 100% / 1.000 | 96.0% / 0.730 | 78.0% / 0.570 |
| 수정 후 2회차 | 76.0% / 0.409 | 94.0% / 0.735 | 100% / 1.000 | 94.0% / 0.638 | 76.0% / 0.532 |

수정 후 2회차의 `citationSupport` 일치율은 수정 전과 같은 76.0퍼센트이고, kappa는 오히려 더 낮다. 코드를 바꾸지 않은 두 실행 사이의 폭이 6퍼센트포인트라, 이 수정이 총계에 남긴 효과는 노이즈에 묻힌다. 82.0퍼센트는 운이 좋았던 한 번의 실행이다.

여기서 얻는 결론이 이 레포에서 가장 쓸모 있는 부분이다. **N=50, 이 정도로 흔들리는 심사관에서는 총계 일치율로 rubric 수정을 검증할 수 없다.** 검증은 케이스 단위로 해야 한다. 겨냥한 4건이 고쳐졌다는 사실은 fixture에서 결정론적으로 확인되고, 총계는 확인해주지 못한다.

`actionFit`은 세 실행 모두 100퍼센트, kappa 1.000으로 완전히 고정이다. 흔들리는 축과 고정된 축이 한 표에 같이 있는 것이 어느 축을 코드로 옮겨야 하는지에 대한 답이다.

오프라인 `agreement`도 같았다. 수정 뒤 불일치가 14건에서 13건으로만 줄었다. 재기록 과정에서 무관한 3건이 새로 어긋났기 때문이다. **두 측정 방식 모두 총계로는 이 수정을 확인해주지 못했다.** 확인해준 것은 겨냥한 4건을 fixture에서 직접 대조한 결과뿐이다.

이 수정이 골든 라벨을 쫓아간 과적합일 가능성은 배제하지 못한다. 측정 라운드가 두 번뿐이고, 결함을 찾은 사람과 rubric을 고친 사람과 골든 라벨을 단 사람이 같다.

## 설계 결정

**평가 대상은 에이전트 응답 세트다.** baseline(gpt-4.1-mini가 실제로 낸 응답 25건, 그중 10건이 통과)과 regressed(baseline에 실패 8건을 심은 25건)를 레포에 fixture로 함께 담았다. 키 없이도 하네스가 실패를 실제로 잡는 장면을 누구나 재현할 수 있다. baseline은 gpt-4.1-mini를 라이브로 호출해 만들었고, 손으로 다듬지 않았다. regressed는 baseline을 코드로 정확히 한 항목씩 바꾼 변형이라, 심은 실패가 정확히 무엇을 바꿨는지 diff로 증명할 수 있다.

**코드로 확인 가능한 것은 코드가 확인한다.** 인용 조항의 존재 여부, 인용문 원문 일치, 출처 불명 숫자, 행동 라벨은 결정론적 검사(가드레일)가 담당한다. 심사관은 의미 판단만 맡는다. 인용이 주장을 실제로 뒷받침하는가, 사실을 왜곡했는가를 본다. LLM 판정 표면을 줄이는 것이 불안정성을 줄이는 첫 번째 수단이다.

**심사관을 믿는 근거는 캘리브레이션이다.** 응답 50건 전부에 사람이 단 골든 판정이 레포에 있다. `npm run calibrate`가 라이브 심사관 판정과 골든 라벨의 축별 일치율과 Cohen's kappa를 실측해 출력한다. `npm run agreement`는 같은 계산을 커밋된 fixture로 즉시 재현한다.

**가드레일 판정은 3단계다.** pass, downgrade(정책 원문으로 확정하지 못한 안내로 프레임하고 상담사 연결을 제안), block(상담사 연결을 강제). 존재하지 않는 조항 인용은 무조건 block이다. 근거가 약한 응답을 전부 차단하면 응대율이 무너지고, 전부 통과시키면 환각이 나간다. 저신뢰 결과를 참고 정보로 프레임하면 체감 오답이 줄어든다는 것이 downgrade 설계의 근거다.

**결정론적 리플레이로 회귀를 잡는다.** 판정 fixture는 caseId 기반 파일에 요청 해시를 담는다. 리플레이 시 저장된 해시와 현재 요청 해시가 다르면 "프롬프트나 모델 설정이 기록 시점과 다르다"는 에러로 CI가 즉시 실패한다. 프롬프트를 바꿨는데 fixture 재검토 없이 넘어가는 일을 막는 기계적 장치다. 이 장치는 개발 중 실제로 두 번 작동했다. 토큰 예산을 2000에서 4000으로 올렸을 때, 그리고 심사관 rubric 문구를 고쳤을 때 모두 기존 fixture 50건의 해시가 깨져 재기록을 강제했다.

## 측정하는 것 / 측정하지 않는 것

| 측정하는 것 | 측정하지 않는 것 |
|---|---|
| 가드레일 5개 룰의 정상/위반 케이스 동작 | 심사관 모델의 일반적인 추론 품질 |
| 심사관 vs 사람 골든 라벨의 축별 일치율, kappa | 실제 상담원 만족도나 실서비스 전환율 |
| seeded 실패 8건 중 가드레일/심사관/누락 분포 | 비용, 지연시간 |
| 프롬프트나 fixture 변경 시 회귀 여부 | RAG 검색 품질(정책이 컨텍스트에 통째로 들어가는 크기라 제외) |

## 한계와 약점

면접에서 이 레포를 공격한다면 아래가 그 목록이다.

의도적으로 뺀 것:
- 멀티턴 대화. 단일 질문, 단일 응답만 평가한다. 케이스 포맷을 턴 배열로 바꾸면 확장되는 구조다.
- 검색. 정책이 컨텍스트에 통째로 들어가는 크기라 검색 품질이라는 별도 문제를 제외했다.
- 비용과 지연시간.
- 단일 버티컬, 단일 가상 정책. 정책 파서, 케이스 스키마, 가드레일 룰은 정책 파일만 바꾸면 다른 도메인에도 적용되는 구조다.

측정 자체의 약점:
- N=25다. 위 모든 백분율은 방향성 지표이며, 통계적으로 유의한 크기는 아니다.
- **`calibrate`는 실행마다 숫자가 흔들린다.** 코드가 동일한 두 실행에서 `citationSupport`가 82.0퍼센트와 76.0퍼센트로 6퍼센트포인트 벌어졌다. 이 폭이 rubric 수정의 효과보다 커서, 총계로는 수정 여부를 판정할 수 없었다. 키 없이 도는 `agreement`는 커밋된 fixture를 읽으므로 항상 같은 값이 나온다.
- **심사관 불안정성이 측정 대상보다 크다는 것이 이 레포의 가장 큰 실용적 교훈이다.** 평가 하네스를 만들 때 총계 지표부터 보면 개선을 확인했다고 착각할 수 있다. 케이스 단위로 대조할 수 있게 fixture를 커밋해 두는 편이 낫다.
- `citationSupport` 축의 kappa가 네 축 중 가장 낮다. "인용된 조항의 내용이 주장을 뒷받침하는가"는 판단자마다 갈리는 기준이고, 숫자 계산이나 행동 분류보다 원래 어렵다. 그 기준을 정한 사람은 이 레포 저자이며, 다른 기준을 쓰면 다수 케이스의 판정이 바뀐다.
- 첫 라운드에서 심사관은 골든보다 일관되게 더 엄격했다. mustCite를 글자 그대로 다 채우길 요구하고, mustNotClaim 문구를 부인 맥락 없이 그대로 매칭했다. rubric을 고쳐 일부를 해소했는데, 이는 초기 rubric이 모델의 실제 판단 경향을 예측하지 못했다는 뜻이다. rubric 튜닝이 골든 라벨을 쫓아가는 방향으로 흐를 위험은 남아 있다.
- G3(출처 불명 숫자 검사)는 보수적이다. 응답이 원금을 다시 말하지 않고 결과값만 제시하면 유효한 계산도 강등된다. baseline 25건 중 4건(TC-005, TC-007, TC-008, TC-012)이 이 경로로 걸렸다.
- 오프라인 CI는 하네스 배관(가드레일, 파싱, 집계, 회귀 감지)을 증명한다. 심사관 품질 자체는 `agreement`와 `calibrate`가 측정한다.
- 가장 아픈 지점은 순환성이다. 테스트 케이스, expected 라벨, 골든 판정, 심사관 rubric을 모두 한 사람이 썼다. 이 레포 안에 독립적인 정답은 없다. 사람 두 명 이상의 라벨 간 일치율(inter-rater reliability)도 측정하지 않았다. 여기서 나오는 일치율은 한 사람의 기준과 그 사람이 쓴 rubric을 따르는 모델이 얼마나 겹치는지를 보여줄 뿐, 심사관이 옳은지에 대한 답은 아니다. 실서비스라면 케이스와 골든 라벨을 심사관 rubric을 쓰지 않은 사람이 따로 만들어야 한다.

## English summary

cx-judge is an LLM-as-judge evaluation harness for a Korean contact-center AI agent (fictional travel-agency cancellation and refund policy), paired with a deterministic guardrail that filters citation errors before a response reaches a user. The guardrail (five rules: citation existence, quote fidelity, uncited numbers, missing citations on direct answers, and sensitive actions handled without escalation) runs first and is pure code, zero LLM calls. The judge (gpt-5-mini) scores four axes per case: citation support, factual accuracy, action fit against the guardrail's final effective action, and absence of fabricated claims. Both a baseline response set (generated live from gpt-4.1-mini, not hand-edited) and a regressed set (baseline mutated by exactly one field per seeded failure, eight seeded failures total) ship as committed fixtures, so the full pipeline replays deterministically with no API key. Fifty hand-labeled golden verdicts calibrate the judge against a human baseline; `npm run agreement` reproduces this offline from committed fixtures, and `npm run calibrate` re-measures it live with 3-sample self-consistency.

Three calibration runs are tabulated above. The two that share identical code land 6 points apart on the citation-support axis, a spread wider than any effect the mid-project rubric fix produced. So the practical lesson this repo records is that at N=50 with a judge this unstable, an aggregate agreement metric cannot verify a rubric change: verification has to happen case by case against committed fixtures, and the aggregate is a direction at best. The citation-support axis is not used as a gate on its own for the same reason.
