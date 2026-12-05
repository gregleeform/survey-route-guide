// Design Ref: §8.7 구간 하나씩 보기 — '앞 지점 → 다음 필지' 하나의 보일 글과 맞출 범위 (순수 계산)

import { legPoints, type RoutePlan } from "./route";
import type { Coord, Parcel, RouteSettings } from "./types";

export type StepInfo = {
  /** 방문 번호: 0은 출발지 */
  fromOrder: number;
  /** 도착하는 필지의 방문 번호, 출발지로 돌아오는 구간이면 null */
  toOrder: number | null;
  from: { name: string; coord: Coord };
  to: { name: string; coord: Coord };
  minutes: number;
  km: number;
  estimated: boolean;
  pending: boolean;
  /** 도착 필지까지 도로 끝에서 걸어야 하면 true, 거리를 알면 walkMeters */
  walk: boolean;
  walkMeters?: number;
  /** 지도를 맞출 지점 */
  focus: Coord[];
  hasPrev: boolean;
  hasNext: boolean;
};

export function stepInfo(settings: RouteSettings, plan: RoutePlan, parcels: readonly Parcel[], index: number): StepInfo | null {
  const leg = plan.legs[index];
  if (!leg) return null;
  const points = legPoints(settings, plan, parcels);
  const [from, to] = [points[index], points[index + 1]];
  const nameOf = (id: string) => (id === "origin" ? "출발지" : (parcels.find((p) => p.id === id)?.address ?? id));
  const walk = leg.roadEndWalk && leg.to !== "origin";
  return {
    fromOrder: leg.from === "origin" ? 0 : index,
    toOrder: leg.to === "origin" ? null : index + 1,
    from: { name: nameOf(leg.from), coord: from },
    to: { name: nameOf(leg.to), coord: to },
    minutes: leg.minutes,
    km: leg.distanceKm,
    estimated: leg.estimated && !leg.pending,
    pending: !!leg.pending,
    walk,
    ...(walk && leg.roadEndMeters !== undefined ? { walkMeters: leg.roadEndMeters } : {}),
    focus: [from, to, ...(leg.path ?? []), ...(walk && leg.roadEndCoord ? [leg.roadEndCoord] : [])],
    hasPrev: index > 0,
    hasNext: index < plan.legs.length - 1,
  };
}
