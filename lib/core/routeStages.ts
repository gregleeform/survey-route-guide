// Design Ref: §7.3 '동선 만드는 중 표시' — [동선 만들기]가 지금 어느 단계인지 보여 주는 단계 목록과 글.
// 단계는 calcPlan이 실제로 하는 일을 따른다. 진행 수(12/30)는 서버 응답이 항목별 진행을 흘려주지 않아 넣지 않는다.

import type { TravelMode } from "./types";

export type StageId = "times" | "heights" | "order" | "draw";

export type Stage = {
  id: StageId;
  /** 단계 표시에 쓰는 짧은 이름 (번호는 화면에서 붙인다) */
  label: string;
  /** 지금 이 단계에서 하는 일 한 줄 */
  line: string;
};

const STAGES: Record<StageId, Stage> = {
  times: { id: "times", label: "구간 시간 받기", line: "구간 시간을 받는 중" },
  heights: { id: "heights", label: "높이 받기", line: "높이를 받는 중" },
  order: { id: "order", label: "순서 정하기", line: "짧게 다닐 순서를 정하는 중" },
  draw: { id: "draw", label: "길 그리기", line: "길을 그리는 중" },
};

/**
 * 이동 수단에 따른 단계 목록 (DESIGN 7.3 표).
 * 높은 곳 먼저는 도보 · 대중교통의 순서에만 쓰므로(3.3), 자차는 켜 두어도 단계가 같다.
 */
export function routeStages(mode: TravelMode, highFirst: boolean): Stage[] {
  if (mode === "car") return [STAGES.times, STAGES.order, STAGES.draw];
  return highFirst ? [STAGES.heights, STAGES.order, STAGES.draw] : [STAGES.order, STAGES.draw];
}
