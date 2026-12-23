import type { enOneFlag } from "./en_oneflag.ts";

// Korean texts of the card "What one stored timestamp changes" (ADR-0006: the Korean text introduces no number, claim or source that the English text lacks). Terms follow Results: 기록, 결합, 공정 상태,
// 재현율, 정밀도, 오경보율, 보관 시간 규칙; a feed is 피드 and a draw is 채취 as everywhere in the lab.
export const koOneFlag: Record<keyof typeof enOneFlag, string> = {
  "oneflag.heading": "저장한 시각 하나가 바꾸는 것",
  "oneflag.lead": "시료를 채취한 뒤 측정하기 전에 피드가 들어가는 합성 사례를, C 기록과 측정 시각만 저장하는 C 기록으로 각각 돌려 같은 질문을 던져 봅니다.",
  "oneflag.q.mismatch": "측정 결과가 잘못된 공정 상태에 결합되는 일이 얼마나 있습니까?",
  "oneflag.q.mismatch.note": "두 비율 모두 전체 요청을 분모로 합니다. 맥락이 어긋난 비율은 결합된 공정 상태가 채취 시점의 공정 상태와 다른 요청의 비율입니다. 결합되지 못한 요청은 어긋남으로 세지 않으므로 두 수치를 함께 읽으십시오. 측정 시각만 저장하는 기록은 그 시각으로 결합합니다.",
  "oneflag.q.detection": "기록만으로 무엇을 검사할 수 있습니까?",
  "oneflag.q.detection.note": "두 시각을 모두 저장하면 이 잘못된 결합은 생기지 않습니다. 채취 시각이 없으면 보관 시간 검사는 작동할 수 없습니다. 보관 시간 규칙은 시료가 얼마나 기다렸는지를 검사하며, 결합을 검사하지는 않습니다. 재현율은 항상 정밀도와 오경보율 옆에 함께 표시합니다. 수치가 없는 항목은 상태와 이유를 보여 줍니다.",
  "oneflag.q.cost": "보관 시간 규칙을 적용하면 기한 내 가용성이 어떻게 달라집니까?",
  "oneflag.cost.note": "보관 시간 규칙에는 두 시각이 모두 필요합니다. C 기록은 보관 시간 한도를 해제했을 때와 규칙을 적용했을 때를 함께 보여 줍니다. 규칙이 거절한 결과는 조회에 보이지 않으므로 그 요청은 가용하지 않습니다. 채취 시각을 저장하지 않는 기록에서는 규칙을 평가할 수 없으며, 그 기록의 가용성은 있는 그대로의 수치만 있습니다. 그 수치에서 한도를 해제한 수치까지는 채취 시각 저장이 바꾸는 부분이고, 한도를 해제한 수치에서 규칙을 적용한 수치까지는 규칙만의 몫입니다.",
  "oneflag.link": "이 실행의 전체 결과 보기",
  "oneflag.edit": "설정 화면에서 이 실행의 설정 고치기",
};
