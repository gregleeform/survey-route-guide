// Design Ref: §7.3 ③ 결과 패널 — 결과 요약 · 날짜별 요약 · 확인할 것 (순수 계산).
// 여러 날로 나눈 경우 날마다 따로 만든 계획을 배열로 받는다. 나누지 않았으면 계획 하나짜리 배열이다.

import type { RoutePlan } from "./route";

export function planKm(plan: RoutePlan): number {
  return Math.round(plan.legs.reduce((sum, leg) => sum + leg.distanceKm, 0) * 10) / 10;
}

/** 하루가 끝나는 시각(0시부터의 분): 복귀하면 돌아오는 시각, 아니면 마지막 필지 조사가 끝나는 시각 */
export function planEndMinutes(plan: RoutePlan, inspectMinutes: number): number {
  if (plan.returnMinutes !== undefined) return plan.returnMinutes;
  const last = plan.arrivalMinutes.at(-1);
  return last === undefined ? plan.departMinutes : last + inspectMinutes;
}

export type ResultSummary = {
  parcels: number;
  totalMinutes: number;
  travelMinutes: number;
  inspectMinutes: number;
  km: number;
  estimatedLegs: number;
};

export function summarizePlans(plans: readonly RoutePlan[]): ResultSummary {
  const sum = (of: (p: RoutePlan) => number) => plans.reduce((total, p) => total + of(p), 0);
  return {
    parcels: sum((p) => p.orderIds.length),
    totalMinutes: sum((p) => p.totalMinutes),
    travelMinutes: sum((p) => p.travelMinutes),
    inspectMinutes: sum((p) => p.inspectMinutes),
    km: Math.round(sum(planKm) * 10) / 10,
    estimatedLegs: sum((p) => p.estimatedLegCount),
  };
}

export type PlanCheck =
  /** 직선거리로 추정한 구간. order는 도착하는 필지의 방문 번호, null이면 출발지로 돌아오는 구간 */
  | { kind: "estimated"; day: number; order: number | null }
  /** 차가 필지까지 못 가서 도로 끝에서 걸어야 하는 필지 */
  | { kind: "roadEnd"; day: number; order: number; meters?: number };

/** "확인할 것": 날짜(0부터)와 방문 번호(날마다 1부터) 순서로 */
export function planChecks(plans: readonly RoutePlan[]): PlanCheck[] {
  return plans.flatMap((plan, day) =>
    plan.legs.flatMap((leg, i): PlanCheck[] => {
      const order = i < plan.orderIds.length ? i + 1 : null;
      const checks: PlanCheck[] = [];
      if (leg.estimated && !leg.pending) checks.push({ kind: "estimated", day, order });
      if (leg.roadEndWalk && order !== null) {
        checks.push({ kind: "roadEnd", day, order, ...(leg.roadEndMeters !== undefined ? { meters: leg.roadEndMeters } : {}) });
      }
      return checks;
    }),
  );
}
