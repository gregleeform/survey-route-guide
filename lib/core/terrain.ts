// Design Ref: §3.3 지형 보기 (플랜 18) — 걷는 구간 판정 · 오르막 합계 · 고도 그래프의 점. 해발은 좌표를 열쇠로 받는다(순서를 바꿔도 다시 묻지 않게).

import { straightDistanceKm } from "./distance";
import type { RoutePlan } from "./route";
import type { Coord, Leg, Parcel, RouteSettings, TravelMode } from "./types";

/** 오르막 · 내리막은 이만큼(m) 이상만 표시하고 합계에도 그것만 더한다. 자료가 몇 m씩 어긋날 수 있다 */
export const CLIMB_MIN_M = 10;

export const heightKey = ({ lat, lng }: Coord) => `${lat},${lng}`;

/** 해발(m). 못 받은 지점은 없거나 null */
export type Heights = ReadonlyMap<string, number | null>;

export type LegClimb =
  | { walked: false }
  /** rise = 걷는 구간의 끝 − 시작(m). 해발을 모르면 null. noParking = 자차에서 차 세우는 곳을 못 찾아 시작을 모름 */
  | { walked: true; rise: number | null; noParking?: true };

function coords(settings: RouteSettings, parcels: readonly Parcel[]): (id: string) => Coord | undefined {
  const byId = new Map(parcels.map((p) => [p.id, p.coord]));
  return (id) => (id === "origin" ? settings.origin.coord : byId.get(id));
}

/** 걷는 구간의 시작과 끝. 걷지 않는 구간은 null. 자차는 차 세우는 곳(P) → 필지만 걷는다 */
function walkEnds(mode: RouteSettings["mode"], leg: Leg, at: (id: string) => Coord | undefined): { from?: Coord; to?: Coord } | null {
  if (mode === "car") return leg.to !== "origin" && leg.roadEndWalk ? { from: leg.roadEndCoord, to: at(leg.to) } : null;
  if (mode === "transit" && !leg.walkFallback) return null;
  return { from: at(leg.from), to: at(leg.to) };
}

/** 구간마다(plan.legs와 같은 순서) 걷는 구간인지와 오르내림 */
export function legClimbs(settings: RouteSettings, plan: RoutePlan, parcels: readonly Parcel[], heights: Heights): LegClimb[] {
  const at = coords(settings, parcels);
  const heightOf = (c: Coord | undefined) => (c ? (heights.get(heightKey(c)) ?? null) : null);
  return plan.legs.map((leg) => {
    const ends = walkEnds(settings.mode, leg, at);
    if (!ends) return { walked: false };
    if (settings.mode === "car" && !ends.from) return { walked: true, rise: null, noParking: true };
    const [from, to] = [heightOf(ends.from), heightOf(ends.to)];
    return { walked: true, rise: from === null || to === null ? null : to - from };
  });
}

export type ClimbTotals = {
  /** 걷는 구간 수 */
  walked: number;
  /** 걸어서 오르고 내리는 높이의 합(m). CLIMB_MIN_M 이상인 구간만 */
  up: number;
  down: number;
  /** 차 세우는 곳을 몰라 "오르막 모름"인 구간 수 */
  noParking: number;
  /** 해발을 못 받아 합계에서 빠진 구간 수 */
  missing: number;
};

export function climbTotals(climbs: readonly LegClimb[]): ClimbTotals {
  const totals: ClimbTotals = { walked: 0, up: 0, down: 0, noParking: 0, missing: 0 };
  for (const c of climbs) {
    if (!c.walked) continue;
    totals.walked += 1;
    if (c.rise === null) totals[c.noParking ? "noParking" : "missing"] += 1;
    else if (c.rise >= CLIMB_MIN_M) totals.up += c.rise;
    else if (-c.rise >= CLIMB_MIN_M) totals.down -= c.rise;
  }
  return totals;
}

/** 해발을 물을 지점: 출발지 · 방문 필지, 자차면 차 세우는 곳까지. 같은 좌표는 한 번만 */
export function heightPoints(settings: RouteSettings, plans: readonly RoutePlan[], parcels: readonly Parcel[]): Coord[] {
  const at = coords(settings, parcels);
  const points = new Map<string, Coord>();
  const add = (c: Coord | undefined) => c && points.set(heightKey(c), c);
  add(settings.origin.coord);
  for (const plan of plans) plan.orderIds.forEach((id) => add(at(id)));
  if (settings.mode === "car") {
    for (const plan of plans) for (const leg of plan.legs) if (leg.roadEndWalk) add(leg.roadEndCoord);
  }
  return [...points.values()];
}

/** 걸어서 오르내린 합계의 글. 걷는 구간이 없으면 빈 글. 잰 곳이 없으면 0m라고 적지 않는다 */
export function climbText({ walked, up, down, noParking, missing }: ClimbTotals): string {
  const measured = walked - noParking - missing;
  const parts = [measured > 0 ? `걸어서 ↑${up}m ↓${down}m${missing > 0 ? " (일부 빠짐)" : ""}` : "", noParking > 0 ? `오르막 모름 ${noParking}곳` : ""];
  return parts.filter(Boolean).join(" · ");
}

/** 높은 곳 먼저: 이만큼(m) 오를 때마다 순서를 정하는 시간표에 1분을 더한다 (나이스미스 규칙) */
export const CLIMB_METERS_PER_MINUTE = 10;
/** 높은 곳 먼저: 대중교통은 순서를 정할 때 직선거리가 이 값(km) 이하인 구간만 걷는다고 어림한다 */
export const TRANSIT_WALK_MAX_KM = 0.7;

/**
 * 높은 곳 먼저: 순서를 정할 때만 지점 a → b에 더하는 시간(분). points는 시간표의 지점(0 = 출발지).
 * 자차이거나 해발을 모르는 지점이 하나라도 있으면 null (모르는 곳을 평지로 치면 순서가 쏠린다).
 */
export function climbPenalty(points: readonly Coord[], mode: TravelMode, heights: Heights): number[][] | null {
  if (mode === "car") return null;
  const known = points.map((p) => heights.get(heightKey(p)) ?? null);
  if (known.some((h) => h === null)) return null;
  const h = known as number[];
  return points.map((from, a) =>
    points.map((to, b) => {
      const rise = h[b] - h[a];
      if (rise < CLIMB_MIN_M) return 0;
      if (mode === "transit" && straightDistanceKm(from, to) > TRANSIT_WALK_MAX_KM) return 0;
      return rise / CLIMB_METERS_PER_MINUTE;
    }),
  );
}

export type GraphPoint = {
  id: string;
  /** 방문 순서 (0 = 출발지) */
  order: number;
  height: number | null;
  /** 이 점에 오려고 걸어서 오른 높이(CLIMB_MIN_M 이상일 때만) */
  rise?: number;
  /** 앞 점에서 이 점까지의 선 전체가 걸어 오르는 길 (자차는 P → 필지만 걸어서 선에는 표시하지 않는다) */
  walkedUp?: true;
};

/** 고도 그래프의 점: 가로축은 방문 순서 */
export function graphPoints(settings: RouteSettings, plan: RoutePlan, parcels: readonly Parcel[], heights: Heights): GraphPoint[] {
  const at = coords(settings, parcels);
  const climbs = legClimbs(settings, plan, parcels, heights);
  const ids = ["origin", ...plan.orderIds, ...(plan.returnMinutes !== undefined ? ["origin"] : [])];
  return ids.map((id, order) => {
    const c = at(id);
    const climb = order > 0 ? climbs[order - 1] : undefined;
    const rise = climb?.walked && climb.rise !== null && climb.rise >= CLIMB_MIN_M ? climb.rise : undefined;
    return {
      id,
      order,
      height: c ? (heights.get(heightKey(c)) ?? null) : null,
      ...(rise !== undefined ? { rise, ...(settings.mode === "car" ? {} : { walkedUp: true as const }) } : {}),
    };
  });
}
