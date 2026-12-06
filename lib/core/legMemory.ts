// Design Ref: §8.5 다시 계산하기 — 순서를 바꾼 뒤 길찾기를 기다리지 않고 계속 바꾸기 (순수 계산).
// 길찾기 결과를 순서 번호가 아니라 "어느 필지 → 어느 필지" 쌍으로 기억한다. 결과가 늦게 와도 그 쌍이 지금 순서에 있으면 넣고, 없으면 기억만 한다.
// 기억은 결과 하나(계산 번호)가 사는 동안만 화면 상태에 둔다.

import { legPoints, moveAcrossDays, moveInOrder, PARCELS_PER_DAY, priceLeg, reorderPlan, splitPlanByDay, swapAcrossDays, swapInOrder, withLegs, type DayPlan, type LegActual, type RoutePlan } from "./route";
import type { Coord, Leg, Parcel, RouteSettings } from "./types";

export type LegMemory = {
  /** 길찾기로 확인한 구간 */
  known: ReadonlyMap<string, Leg>;
  /** 물었지만 값을 얻지 못한 쌍: 추정값으로 두고 스스로 다시 묻지 않는다 */
  failed: ReadonlySet<string>;
  /** 걸어 들어가야 하는 필지의 도로 끝 좌표 (필지 id별) */
  roadEnds: ReadonlyMap<string, Coord>;
};

/** 기억을 함께 들고 다니는 결과 */
export type CheckingResult = {
  /** 계산 번호: 새로 계산하거나 결과를 버릴 때만 바뀐다 (순서 바꾸기 · 나누기 · 합치기로는 바뀌지 않는다) */
  calc: number;
  settings: RouteSettings;
  parcels: Parcel[];
  plan: RoutePlan;
  /** 여러 날로 나눈 경우 일차별 동선 */
  days: RoutePlan[] | null;
  dayIndex: number;
  memory: LegMemory;
  /** 방금 바꾼 순서를 되돌릴 수 있으면 알릴 말과 바꾸기 전 계획 */
  undo?: Undo | null;
};

export type Undo = { message: string; plan: RoutePlan; days: RoutePlan[] | null };

export type LegRequest = {
  key: string;
  /** 값을 채워 넣을 바탕 구간 */
  leg: Leg;
  /** 길찾기에 보낼 두 지점 */
  points: [Coord, Coord];
};

export type LegAnswer = { request: LegRequest; actual: LegActual };

const legKey = (leg: Pick<Leg, "from" | "to">) => `${leg.from}>${leg.to}`;
const plansOf = (r: Pick<CheckingResult, "plan" | "days">) => r.days ?? [r.plan];

/** 처음 계산한 결과에서 기억을 만든다. roadEnds는 시간표 단계에서 알아낸 도로 끝(있으면 경로보다 먼저 쓴다) */
export function initialMemory(plan: Pick<RoutePlan, "legs">, roadEnds: ReadonlyMap<string, Coord> = new Map()): LegMemory {
  return {
    known: new Map(plan.legs.filter((l) => !l.estimated).map((l) => [legKey(l), l])),
    failed: new Set(plan.legs.filter((l) => l.estimated).map(legKey)),
    // 구간에 남은 도로 끝 좌표를 쓴다. roadEnds는 첫 조회가 실패해 구간에 좌표가 없을 때를 위한 시간표의 값이다
    roadEnds: new Map([...plan.legs.flatMap((l) => (l.roadEndCoord ? [[l.to, l.roadEndCoord] as const] : [])), ...roadEnds]),
  };
}

/** 계획의 추정값 구간에 기억을 넣는다: 아는 쌍은 그 값으로, 실패한 쌍은 추정값으로, 나머지는 확인 중으로 */
function fill(settings: RouteSettings, plan: RoutePlan, memory: LegMemory): RoutePlan {
  let changed = false;
  const legs = plan.legs.map((leg) => {
    if (!leg.estimated) return leg;
    const known = memory.known.get(legKey(leg));
    const pending = !known && !memory.failed.has(legKey(leg));
    if (!known && pending === !!leg.pending) return leg;
    changed = true;
    if (known) return known;
    const rest = { ...leg };
    delete rest.pending;
    return pending ? { ...rest, pending: true } : rest;
  });
  return changed ? withLegs(settings, plan, legs) : plan;
}

/** 새로 생긴 구간은 전에 실패했더라도 한 번 더 묻는다 */
function retry(memory: LegMemory, legs: readonly Leg[]): LegMemory {
  const failed = new Set(memory.failed);
  legs.forEach((l) => failed.delete(legKey(l)));
  return { ...memory, failed };
}

/** 바꾼 계획들(일차 번호별. 나누지 않았으면 0)을 결과에 넣고, 새 구간을 확인 중으로 둔다 */
function replacePlans<T extends CheckingResult>(result: T, changed: ReadonlyMap<number, DayPlan>, message: string): T {
  const plans = plansOf(result);
  // 새 구간이 없어도 순서가 바뀐 계획은 넣는다
  if ([...changed].every(([day, next]) => next.plan === plans[day])) return result;
  const fresh = [...changed.values()].flatMap((d) => d.freshLegIndexes.map((i) => d.plan.legs[i]));
  const memory = retry(result.memory, fresh);
  const put = (plan: RoutePlan, day: number) => {
    const next = changed.get(day);
    return next ? fill(result.settings, next.plan, memory) : plan;
  };
  const undo: Undo = { message, plan: result.plan, days: result.days };
  return result.days ? { ...result, memory, undo, days: result.days.map(put) } : { ...result, memory, undo, plan: put(result.plan, 0) };
}

/** 보고 있는 계획(나눴으면 그 일차)에서 from번째 필지를 to번째 자리로 옮긴다. 바뀌는 것이 없으면 그대로 돌려준다 */
export function reorderResult<T extends CheckingResult>(result: T, from: number, to: number): T {
  const day = result.days ? result.dayIndex : 0;
  const view = plansOf(result)[day];
  const moved = reorderPlan(result.settings, view, result.parcels, moveInOrder(view.orderIds, from, to));
  return replacePlans(result, new Map([[day, moved]]), `${from + 1}번을 ${to + 1}번 자리로 옮겼어요`);
}

/** 필지를 그날 안에서 한 칸 앞(-1)이나 뒤(+1)로 옮긴다. 보고 있지 않은 날의 필지도 된다 */
export function stepResult<T extends CheckingResult>(result: T, id: string, step: -1 | 1): T {
  const plans = plansOf(result);
  const day = plans.findIndex((p) => p.orderIds.includes(id));
  if (day < 0) return result;
  const { orderIds } = plans[day];
  const from = orderIds.indexOf(id);
  const moved = reorderPlan(result.settings, plans[day], result.parcels, moveInOrder(orderIds, from, from + step));
  return replacePlans(result, new Map([[day, moved]]), `${result.days ? `${day + 1}일차 ` : ""}${from + 1}번을 ${from + step + 1}번 자리로 옮겼어요`);
}

/**
 * 필지를 다른 날로 옮긴다(나눈 상태에서만). 받는 날이 하루 기준 이상이 되면 알림에 곳 수를 적고,
 * 보내는 날이 비면 하루짜리 동선으로 합친다.
 */
export function moveDayResult<T extends CheckingResult>(result: T, id: string, toDay: number): T {
  const { days } = result;
  const fromDay = days?.findIndex((p) => p.orderIds.includes(id)) ?? -1;
  if (!days || fromDay < 0 || fromDay === toDay || !days[toDay]) return result;
  const moved = moveAcrossDays(result.settings, result.parcels, { plan: days[fromDay], id }, days[toDay]);
  if (!moved) return result;
  const size = moved.to.plan.orderIds.length;
  const emptied = moved.from.plan.orderIds.length === 0;
  const where = `${fromDay + 1}일차 ${days[fromDay].orderIds.indexOf(id) + 1}번을 ${toDay + 1}일차 ${moved.index + 1}번 자리로`;
  const message = emptied ? `${where} 옮기고 하루로 합쳤어요` : `${where} 옮겼어요${size >= PARCELS_PER_DAY ? ` (${toDay + 1}일차 ${size}곳)` : ""}`;
  const next = replacePlans(result, new Map([[fromDay, moved.from], [toDay, moved.to]]), message);
  return emptied ? { ...next, plan: next.days![toDay], days: null, dayIndex: 0 } : next;
}

/** 두 필지의 자리를 맞바꾼다. 같은 날이면 그 안에서, 다른 날이면 두 날 사이에서. 바뀌는 것이 없으면 그대로 돌려준다 */
export function swapResult<T extends CheckingResult>(result: T, a: string, b: string): T {
  const plans = plansOf(result);
  const dayOf = (id: string) => plans.findIndex((p) => p.orderIds.includes(id));
  const [first, second] = [dayOf(a), dayOf(b)];
  if (a === b || first < 0 || second < 0) return result;
  const name = (id: string, day: number) => `${result.days ? `${day + 1}-` : ""}${plans[day].orderIds.indexOf(id) + 1}`;
  const message = `${name(a, first)} ↔ ${name(b, second)} 바꿨어요`;
  if (first === second) {
    const { orderIds } = plans[first];
    const order = swapInOrder(orderIds, orderIds.indexOf(a), orderIds.indexOf(b));
    return replacePlans(result, new Map([[first, reorderPlan(result.settings, plans[first], result.parcels, order)]]), message);
  }
  const swapped = swapAcrossDays(result.settings, result.parcels, { plan: plans[first], id: a }, { plan: plans[second], id: b });
  return swapped ? replacePlans(result, new Map([[first, swapped[0]], [second, swapped[1]]]), message) : result;
}

/** 방금 바꾼 순서를 되돌린다(바로 앞 한 번). 아는 구간은 기억에서 채우므로 다시 묻지 않는다 */
export function undoResult<T extends CheckingResult>(result: T): T {
  const { undo, memory, settings } = result;
  if (!undo) return result;
  return { ...result, undo: null, plan: fill(settings, undo.plan, memory), days: undo.days?.map((d) => fill(settings, d, memory)) ?? null };
}

/** 하루 18곳씩 나눈다. 하루짜리면 그대로 돌려준다 */
export function splitResult<T extends CheckingResult>(result: T): T {
  const split = splitPlanByDay(result.settings, result.plan, result.parcels);
  if (split.length < 2) return result;
  const memory = retry(result.memory, split.flatMap((d) => d.freshLegIndexes.map((i) => d.plan.legs[i])));
  return { ...result, memory, undo: null, days: split.map((d) => fill(result.settings, d.plan, memory)), dayIndex: 0 };
}

/** 나눈 동선을 하나로 합친다: 지금의 날마다 순서를 1일차부터 이어 붙인다. 바꾸지 않았으면 나누기 전 동선 그대로다 */
export function mergeResult<T extends CheckingResult>(result: T): T {
  const { days, plan, settings, parcels } = result;
  if (!days) return result;
  const order = days.flatMap((d) => d.orderIds);
  const merged = { ...result, days: null, dayIndex: 0, undo: null };
  if (order.join() === plan.orderIds.join()) return { ...merged, plan: fill(settings, plan, result.memory) };
  // 아는 구간과 도로 끝 표시는 나누기 전 동선과 날마다의 동선에서 이어받는다
  const next = reorderPlan(settings, { ...plan, legs: [...plan.legs, ...days.flatMap((d) => d.legs)] }, parcels, order);
  const memory = retry(result.memory, next.freshLegIndexes.map((i) => next.plan.legs[i]));
  return { ...merged, memory, plan: fill(settings, next.plan, memory) };
}

/** 길찾기에 물어야 할 구간 (같은 쌍은 한 번) */
export function pendingRequests(result: CheckingResult): LegRequest[] {
  const out = new Map<string, LegRequest>();
  for (const plan of plansOf(result)) {
    const points = legPoints(result.settings, plan, result.parcels, result.memory.roadEnds);
    plan.legs.forEach((leg, i) => {
      if (leg.pending) out.set(legKey(leg), { key: legKey(leg), leg, points: [points[i], points[i + 1]] });
    });
  }
  return [...out.values()];
}

/** 확인 중인 구간 수 */
export function pendingLegCount(result: Pick<CheckingResult, "plan" | "days">): number {
  return plansOf(result).reduce((sum, plan) => sum + plan.legs.filter((l) => l.pending).length, 0);
}

/** 길찾기의 답을 기억하고 지금 순서에 넣는다. calc가 지금 결과의 계산 번호와 다르면(이전 계산의 늦은 응답) 버린다 */
export function applyAnswers<T extends CheckingResult>(result: T, calc: number, answers: readonly LegAnswer[]): T {
  if (calc !== result.calc) return result;
  const known = new Map(result.memory.known);
  const failed = new Set(result.memory.failed);
  const roadEnds = new Map(result.memory.roadEnds);
  for (const { request, actual } of answers) {
    if (!actual.ok) {
      failed.add(request.key);
      continue;
    }
    const leg = priceLeg(request.leg, actual);
    known.set(request.key, leg);
    failed.delete(request.key);
    if (leg.roadEndCoord && !roadEnds.has(leg.to)) roadEnds.set(leg.to, leg.roadEndCoord);
  }
  const memory = { known, failed, roadEnds };
  return { ...result, memory, plan: fill(result.settings, result.plan, memory), days: result.days?.map((d) => fill(result.settings, d, memory)) ?? null };
}
