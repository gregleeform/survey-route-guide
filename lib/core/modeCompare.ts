// Design Ref: §3.3 이동 수단 비교 (플랜 08) — 카드 값 · 막대 길이 · 쓸 길찾기 횟수 어림 · 같은 조건 · 수단 바꾸기 (순수 계산).
// 비교하는 수단은 자차 · 대중교통 · 도보 셋이다(지금 수단 카드 + 나머지 둘). 다른 수단의 길찾기는 [계산해 보기]를 누를 때만 하고(Workspace), 여기서는 그 결과를 묶기만 한다.
// 비교 결과는 화면 상태에만 둔다(저장하지 않음).

import { initialMemory, type CheckingResult } from "./legMemory";
import { planRoute, roadEndsFromPaths, type RoutePlan } from "./route";
import { planEndMinutes, planKm } from "./summary";
import type { Coord, Parcel, RouteSettings, TravelMode } from "./types";

/** 비교에서 다루는 결과: 기억을 든 결과에 제외한 필지 · 안내 · 지도에서 꺼 둔 날이 더 붙는다 */
export type CompareResult = CheckingResult & { excluded: Parcel[]; notice: string; hiddenDays: number[] };

/** 날마다의 필지(그날의 방문 순서대로). 나누지 않았으면 전체 한 묶음. 다른 수단으로 계산할 때도 날마다 같은 필지를 쓴다 */
export function dayGroups(result: Pick<CheckingResult, "plan" | "days" | "parcels">): Parcel[][] {
  const byId = new Map(result.parcels.map((p) => [p.id, p]));
  return (result.days ?? [result.plan]).map((plan) => plan.orderIds.flatMap((id) => (byId.has(id) ? [byId.get(id) as Parcel] : [])));
}

/** 날마다 어떤 필지가 들었는지(날 안의 순서는 빼고)를 나타내는 값. 계산해 둔 결과가 지금 결과와 같은 조건인지 가리는 데 쓴다 */
export function groupsKey(result: Pick<CheckingResult, "plan" | "days">): string {
  return (result.days ?? [result.plan]).map((p) => [...p.orderIds].sort().join(",")).join("|");
}

/** 두 결과가 날마다 같은 필지를 담고 있는가. 나누기 · 합치기 · 다른 날로 옮기기는 달라지고, 같은 날 안의 순서 바꾸기는 그대로다 */
export function sameGroups(a: Pick<CheckingResult, "plan" | "days">, b: Pick<CheckingResult, "plan" | "days">): boolean {
  return groupsKey(a) === groupsKey(b);
}

/**
 * 그 수단으로 계산할 때 쓸 길찾기 횟수의 어림 (DESIGN 8.3 표). 날마다 더한다.
 * 대중교통 · 도보는 정해진 순서의 구간 수, 자차는 시간표(지점 수만큼) + 구간 수다. 반경 밖 보완과 도로 끝 찾기는 세지 않는다("약").
 */
export function estimateCalls(mode: TravelMode, parcelsPerDay: readonly number[], endMode: RouteSettings["endMode"]): number {
  return parcelsPerDay.reduce((sum, n) => {
    if (n <= 0) return sum;
    const legs = n + (endMode === "return" ? 1 : 0);
    return sum + (mode === "car" ? n + 1 + legs : legs);
  }, 0);
}

export type CardSummary = {
  days: number;
  totalMinutes: number;
  /** 날마다 끝나는 시각 (하루 0시부터의 분) */
  endMinutes: number[];
  km: number;
  estimatedLegs: number;
  /** 전체 구간 수 */
  legs: number;
  /** 대중교통: 환승 횟수의 합과 도보 구간 수 */
  transfers: number;
  walkLegs: number;
  /** 자차: 도로 끝에서 걸어야 하는 필지 수 */
  roadEndParcels: number;
};

export function cardSummary(plans: readonly RoutePlan[], settings: Pick<RouteSettings, "inspectMinutes">): CardSummary {
  const legs = plans.flatMap((p) => p.legs);
  return {
    days: plans.length,
    totalMinutes: plans.reduce((sum, p) => sum + p.totalMinutes, 0),
    endMinutes: plans.map((p) => planEndMinutes(p, settings.inspectMinutes)),
    km: Math.round(plans.reduce((sum, p) => sum + planKm(p), 0) * 10) / 10,
    estimatedLegs: plans.reduce((sum, p) => sum + p.estimatedLegCount, 0),
    legs: legs.length,
    transfers: legs.reduce((sum, l) => sum + (l.transfers ?? 0), 0),
    walkLegs: legs.filter((l) => l.walkFallback).length,
    roadEndParcels: legs.filter((l) => l.roadEndWalk).length,
  };
}

/** 대중교통 · 도보 카드의 안내 — 순서를 정한 방식은 늘 알리고, 길찾기로 못 잰 구간이 있으면 그만큼 낮춰 말한다 */
export function straightOrderNote({ estimatedLegs, legs }: Pick<CardSummary, "estimatedLegs" | "legs">): string {
  const order = "순서는 직선거리로 어림했어요.";
  if (estimatedLegs === 0) return `${order} 정해진 구간만 실제 길로 쟀어요.`;
  if (estimatedLegs < legs) return `${order} 정해진 구간을 실제 길로 쟀고, 못 잰 ${estimatedLegs}구간은 추정값이에요.`;
  return `${order} 길찾기로 잰 구간이 없어 시간 · 거리도 모두 추정값이에요.`;
}

/** 막대 길이(%): 계산한 수단 가운데 가장 긴 것을 100%로 잡는다. 계산하지 않은 수단(null)은 0 */
export function barPercents(totals: readonly (number | null)[]): number[] {
  const max = Math.max(0, ...totals.map((t) => t ?? 0));
  return totals.map((t) => (t === null || max <= 0 ? 0 : Math.round((t / max) * 1000) / 10));
}

/** 계획들에서 구간 기억을 새로 만든다 (되돌리기 · 확인 중인 구간 기억은 비교와 함께 버린다) */
function freshMemory(plans: readonly RoutePlan[], extraRoadEnds: ReadonlyMap<string, Coord> = new Map()) {
  const roadEnds = new Map<string, Coord>([...plans.flatMap((p) => [...roadEndsFromPaths(p)]), ...extraRoadEnds]);
  return initialMemory({ legs: plans.flatMap((p) => p.legs) }, roadEnds);
}

/**
 * 다른 수단으로 새로 계산한 계획들을 지금 결과와 같은 조건(필지 · 출발지 · 끝내는 곳 · 조사 시간 · 날짜 · 출발 시각)의 결과로 묶는다.
 * planned는 날마다 하나씩(나누지 않았으면 하나)이고, 지금 결과가 나눈 동선이면 일차별 계획으로 넣는다.
 */
export function assembleOtherResult<R extends CompareResult>(
  current: R,
  mode: TravelMode,
  planned: readonly { plan: RoutePlan; roadEnds: ReadonlyMap<string, Coord> }[],
  notice: string,
  calc: number,
): R {
  const settings = { ...current.settings, mode };
  const plans = planned.map((p) => p.plan);
  const split = current.days !== null;
  // 나눈 동선의 '합치기'가 쓰는 바탕 계획: 필지 전체를 한 번씩 방문하는 직선거리 계획
  // 이 바탕은 해발 없이 만든 순서라 '높은 곳 먼저' 표시를 떼어 둔다
  const plan = split ? { ...planRoute(settings, current.parcels), highFirst: undefined } : plans[0];
  const roadEnds = new Map<string, Coord>(planned.flatMap((p) => [...p.roadEnds]));
  return { ...current, undo: null, settings, calc, notice, plan, days: split ? plans : null, dayIndex: 0, hiddenDays: [], memory: freshMemory(plans, roadEnds) };
}

/**
 * [이 수단으로 보기]: 계산해 둔 결과로 바꾸고, 바꾸기 전 결과(손으로 바꾼 순서 포함)는 그 수단의 카드로 남긴다.
 * 되돌리기 알림과 구간 기억은 버린다. 계산해 둔 결과가 없거나, 계산한 뒤 날마다의 필지 묶음이 바뀌었으면 null.
 */
export function switchResult<R extends CompareResult>(
  current: R,
  saved: Partial<Record<TravelMode, R>>,
  target: TravelMode,
  calc: number,
): { result: R; saved: Partial<Record<TravelMode, R>> } | null {
  const next = saved[target];
  if (!next || !sameGroups(next, current)) return null;
  const rest = { ...saved };
  delete rest[target];
  rest[current.settings.mode] = { ...current, undo: null };
  const result = { ...next, calc, undo: null, dayIndex: 0, hiddenDays: [], memory: freshMemory(next.days ?? [next.plan]) };
  return { result, saved: rest };
}
