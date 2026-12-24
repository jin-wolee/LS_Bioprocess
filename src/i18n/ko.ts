import { BREAKOUT_PUBLIC } from "../generated/breakout_public.ts";
import { POOL_PUBLIC } from "../pool_offer.ts";
import type { Key, enBase } from "./en.ts";
import { koBreakout } from "./ko_breakout.ts";
import { koChallenge } from "./ko_challenge.ts";
import { koLineage } from "./ko_lineage.ts";
import { koNotes } from "./ko_notes.ts";
import { koOneFlag } from "./ko_oneflag.ts";
import { koPool } from "./ko_pool.ts";
import { koAct } from "./ko_act.ts";
import { koDrill } from "./ko_drill.ts";
import { koItems } from "./ko_items.ts";
import { koPlant } from "./ko_plant.ts";
import { koResults } from "./ko_results.ts";
import { koSetup } from "./ko_setup.ts";
import { koTour } from "./ko_tour.ts";
import { koTrail } from "./ko_trail.ts";

// Korean texts (ADR-0006: English first, Korean on a toggle). Typed Record<Key, string>, so a missing key is a type error. The Korean text introduces no number, claim or source that the
// English text lacks (engine/tests/lab/i18n.test.ts). Terms follow site/infographic/src/i18n.js where one exists there (the grades, the provisional chip).
const koBase: Record<keyof typeof enBase, string> = {
  // B1: the product name is not translated (the author, 2026-11-04). This key equals the English on purpose; the parity checks of scripts/qa/qa_checks.py (KEPT_IN_ENGLISH) leave it out of their count.
  "breakout.refused.heading": "이 빌드는 오염 이벤트 역추적 화면을 제공하지 않습니다",
  "breakout.refused.text": "오염 이벤트의 입력과 지연 시간, 로트 토폴로지는 아직 모두 재확인되지 않은 출처에 기대고 있고, 확장 기능의 어떤 것도 그 출처가 재확인되기 전에는 공개 페이지에 올리지 않습니다. 로컬 빌드는 이 화면을 공개용 아님으로 표시해 보여 줍니다.",
  "app.title": "Sample Lineage Lab",
  "app.skip": "본문으로 건너뛰기",
  "app.source": "소스 코드",
  "error.worker.recovery": "페이지를 새로고침해 다시 시도하고, 문제가 계속되면 다른 브라우저를 이용하세요.",
  "app.footer": "합성 데이터입니다. 표시된 입력 아래의 시뮬레이션 결과이며 실제 공장에 대한 예측이 아닙니다.",
  "app.loading": "Worker에서 엔진을 시작하는 중입니다.",

  "nav.label": "화면",
  "nav.home": "홈",
  "nav.setup": "설정",
  "nav.results": "결과",
  "nav.lineage": "계보",
  "nav.challenge": "챌린지",
  "nav.breakout": "역추적",
  "nav.notes": "노트",

  "controls.menu": "메뉴",
  "controls.site": "해설 페이지",
  "controls.lang.label": "언어",
  "controls.lang.switch": "English",
  "controls.theme.label": "테마",
  "controls.theme.auto": "시스템 설정 따르기",
  "controls.theme.light": "라이트",
  "controls.theme.dark": "다크",

  "home.heading": "브라우저에서 돌리는 합성 공장",
  "home.lead": "바이오리액터들이 at-line 분석기를 나눠 쓰고, 분석기에 도착한 모든 시료는 계보로 추적됩니다. 이 랩은 같은 합성 실행을 여러 데이터 아키텍처로 기록하고, 각 기록이 나중에 무엇을 복원할 수 있는지 비교합니다.",
  "home.notice": "여기 있는 모든 것은 합성입니다. 이 페이지는 아래에 나열된 입력으로 시뮬레이션을 돌릴 뿐이며, 실제 공장을 설명하지도 예측하지도 않습니다.",
  "home.versions.heading": "버전",
  "home.versions.engine": "엔진 버전",
  "home.versions.schema": "스키마 버전",
  "home.run.heading": "기본 시나리오 한 번 실행",
  "home.run.lead": "시드 하나로, 이 방문에서, 이 브라우저 안에서 시뮬레이션된 공장이 만든 이벤트의 개수입니다. 표시된 입력 아래의 시뮬레이션 결과이며 실제 공장에 대한 사실이 아닙니다.",
  "home.run.pending": "실행을 기다리는 중입니다.",
  "home.about.summary": "이 실행에 대해: 검사와 입력값",
  "home.inputs.heading": "기본 시나리오의 입력",
  "home.inputs.lead": "모든 입력에는 가정 원장에서의 항목 id와 그 항목의 등급이 붙습니다. \"잠정\"이라는 말은 출처를 아직 다 다시 읽지 않은 입력이라는 뜻입니다.",

  "result.label": "시뮬레이션 결과",
  "result.scenario": "시나리오",
  "result.seeds": "시드",
  "result.engine": "엔진 버전",
  "result.architectures": "아키텍처",
  "result.architectures.none": "없음: 이 실행은 아무것도 기록하지 않습니다",
  "result.check": "브라우저 검사",
  "result.check.pending": "미검사",
  "result.check.identical": "통과",
  "result.check.failed": "검증되지 않음",
  "result.check.error": "미검사",
  "result.events.type": "이벤트 유형",
  "result.events.count": "이벤트",
  "result.events.total": "전체 이벤트",

  "check.label": "브라우저 검사",
  "check.chip.pending": "실행 중",
  "check.chip.identical": "통과",
  "check.chip.failed": "실패",
  "check.chip.error": "실행 불가",
  "check.banner.pending": "브라우저 검사를 실행하는 중입니다. 지금 보이는 결과는 아직 검사되지 않았습니다.",
  "check.banner.identical": "브라우저 검사 통과: 이 브라우저는 기준 실행을 바이트 단위까지 똑같이 재현합니다.",
  "check.banner.failed": "브라우저 검사 실패: 이 브라우저가 기준과 다른 결과를 냈습니다. 아래 결과는 검증되지 않았습니다. 컴파일러 결함인지 다른 엔진의 차이인지는 이 페이지가 구분할 수 없습니다.",
  "check.banner.error": "브라우저 검사를 실행하지 못했습니다. 결과는 검사되지 않았습니다. 이유:",
  "check.detail.heading": "비교한 항목",
  "check.part.truth": "기본 시나리오의 실제 로그 해시를 기준과 비교",
  "check.part.repeats": "같은 시드의 반복 실행끼리 일치",
  "check.part.cells": "한 시드의 지표 셀을 기준과 비교",
  "check.part.equal": "일치",
  "check.part.differs": "다름",
  "check.scope": "다루는 범위: 기본 시나리오의 열린 루프뿐입니다. 실제 로그는 시드 {seeds}에서, 지표 셀은 시드 {cell_seed}에서 각각 빌드 시점에 Node로 만든 기준과 비교합니다. 다른 시나리오는 모두 다루지 않으며, {closed_loop}의 닫힌 루프도 다루지 않습니다.",

  "error.heading": "엔진이 문제를 보고했습니다",
  "error.invalid_spec": "실행 요청이 거부되었습니다:",
  "error.engine_error": "엔진이 다음 메시지와 함께 멈췄습니다:",
  "error.worker": "Worker를 시작하지 못했거나 멈췄습니다:",
  "error.cancelled": "실행이 시드 사이에서 중단되었습니다:",
  "error.locked": "이 실행이 열린 챌린지라서 요청이 거절되었습니다:",
  "error.heading.cancelled": "실행이 취소되었습니다",
  "error.heading.refused": "실행이 시작되지 않았습니다",

  "grade.S": "출처 확인",
  "grade.P": "대리지표",
  "grade.D": "유도",
  "grade.A": "가정",
  "grade.provisional": "잠정",
};

export const ko = { ...koBase, ...koSetup, ...koResults, ...koNotes, ...koLineage, ...koChallenge, ...((import.meta.env.VITE_LAB_LOCAL === "1" || BREAKOUT_PUBLIC) ? koBreakout : {}), ...((import.meta.env.VITE_LAB_LOCAL === "1" || POOL_PUBLIC) ? koPool : {}), ...koPlant, ...koDrill, ...koAct, ...koItems, ...koTour, ...koTrail, ...koOneFlag } as Record<Key, string>;
