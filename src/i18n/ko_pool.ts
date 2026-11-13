// 풀 계보(SC10)와 공유 HPLC(SC15) 표의 한국어 문구 (docs/design/lab_ui.md 10절과 27절 8항, ADR-0006: 한국어는 숫자, 주장, 출처를 새로 들이지 않는다). en_pool.ts와 같은 키와 {자리표시자}를 가진다.
import type { enPool } from "./en_pool.ts";

export const koPool: Record<keyof typeof enPool, string> = {
  "pool.local.notice": "공개용 아님. 이 로컬 빌드는 풀 계보와 공유 HPLC 표의 입력이 아직 모두 재확인되지 않은 출처에 기대고 있는데도 이를 보여 줍니다. 공개 빌드는 이 표들을 제공하지 않습니다.",

  "pool.heading": "풀 계보: 이 풀 샘플은 어느 배치에서 왔나?",
  "pool.lead": "이 실행은 서로 다른 배치의 단백질 A 사이클을 풀로 합칩니다. 각 기록마다, 계보 조회가 진실 로그의 배치를 정확히 돌려주고 측정된 모든 분석 항목의 결과도 갖고 있는 풀 샘플의 비율과, 정확하지 않은 샘플이 서로 겹치지 않는 네 경우로 어떻게 나뉘는지를 보여 줍니다. 각 비율은 분모에 대한 개수이고 범위는 시드 간 분포입니다. 이를 하나로 합친 점수는 없고 여기서 기록의 순서를 매기지 않습니다.",
  "pool.inputs.heading": "풀 블록의 입력",
  "pool.inputs.lead": "풀 수치가 기대는 것: 풀의 진실 값, 계획의 크기, 샘플을 뽑는 지연. 계획에는 출처가 없습니다. 시나리오 파일의 시험 설계 선택이지 발견이 아닙니다.",
  "pool.metric.exact": "정확히 복원됨, 풀 샘플 비율",
  "pool.metric.shares.no_origin": "정확하지 않음: 기원이 돌아오지 않음, 풀 샘플 비율",
  "pool.metric.shares.extra_origin": "정확하지 않음: 배치가 더 돌아옴, 풀 샘플 비율",
  "pool.metric.shares.partial": "정확하지 않음: 배치가 빠짐, 풀 샘플 비율",
  "pool.metric.shares.result_missing": "정확하지 않음: 결과가 빠짐, 풀 샘플 비율",
  "pool.metric.after_horizon": "기간 종료 뒤에 측정된 풀 결과, 개수",

  "hplc.heading": "공유 HPLC: 역가와 SEC 순도가 한 장비를 나눠 쓸 때의 비용",
  "hplc.lead": "같은 플랜트를 사례가 정한 대기열 정책과 두 방법 사이의 전환 시간마다 실행합니다. 이는 실행의 진실 수량이라 어느 기록에서나 같으므로 기록을 만들지 않습니다. 사례는 나열할 뿐 순서를 매기지 않고, 모든 수치는 시드에 걸친 중앙값과 그 분포입니다.",
  "hplc.seeds.note": "버튼은 위 결과의 시드로 요청합니다. 시드마다 모든 사례에 대해 플랜트를 한 번씩 실행합니다.",
  "hplc.run": "공유 HPLC 사례 실행",
  "hplc.running": "사례를 실행하는 중입니다.",
  "hplc.empty": "아직 공유 HPLC 결과가 없습니다.",
  "hplc.inputs.heading": "모든 사례가 공유하는 입력",
  "hplc.inputs.lead": "사례가 바꾸지 않는 공유 프로파일의 파라미터이며 각각 원장 ID가 붙습니다. 대기열 정책과 전환 시간은 사례마다 함께 표시합니다.",
  "hplc.case.heading": "사례",
  "hplc.input.policy": "대기열 정책",
  "hplc.group.hold": "첫 HPLC 방문의 보관 시간, 방법별",
  "hplc.group.work": "전환과 준비",
  "hplc.group.util": "HPLC 가동률",
  "hplc.metric.hold_time.started": "시작된 방문, 요청된 방문 대비 비율",
  "hplc.metric.hold_time.median_s": "보관 시간 중앙값 (초)",
  "hplc.metric.hold_time.p90_s": "보관 시간 백분위 구십 (초)",
  "hplc.metric.changeovers": "근무일당 전환 횟수",
  "hplc.metric.setup_share": "가동 시간 중 준비 비중",
};
