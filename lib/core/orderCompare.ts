// Design Ref: §3.3 높은 곳 먼저 (플랜 19-3) — 고른 순서와 오르막을 따지지 않은 순서의 비교. 두 순서 모두 직선거리 어림이라 같은 잣대다.

import { buildFallbackMatrix } from "./fallback";
import type { RoutePlan } from "./route";
import { CLIMB_METERS_PER_MINUTE, climbPenalty, heightKey, type Heights } from "./terrain";
import { pathCost } from "./tsp";
import type { Parcel, RouteSettings } from "./types";

export type OrderTotals = {
  /** 걸어서 오르는 높이의 합(m) */
  up: number;
  /** 직선거리로 어림한 이동 시간(분) */
  minutes: number;
};

export type OrderCompare = {
  high: OrderTotals;
  plain: OrderTotals;
  /** 오르막을 따지지 않은 순서의 해발(출발지부터, 돌아오면 출발지까지). 두 순서가 같으면 null */
  plainHeights: number[] | null;
};

/** 비교할 것이 없으면(옵션 없이 만듦 · 직접 바꿈 · 여러 날로 끊은 하루 · 해발 모름) null */
export function compareOrders(settings: RouteSettings, plan: RoutePlan, parcels: readonly Parcel[], heights: Heights): OrderCompare | null {
  const { plainIds, extraMinutes } = plan.highFirst ?? {};
  if (!plainIds || extraMinutes === undefined || plan.manual) return null;

  const coordOf = new Map(parcels.map((p) => [p.id, p.coord]));
  const coords = plan.orderIds.map((id) => coordOf.get(id));
  if (coords.some((c) => !c)) return null;
  const points = [settings.origin.coord, ...coords.map((c) => c!)];
  const penalty = climbPenalty(points, settings.mode, heights);
  if (!penalty) return null;

  const node = new Map(plan.orderIds.map((id, i) => [id, i + 1]));
  const high = plan.orderIds.map((id) => node.get(id)!);
  const plain = plainIds.map((id) => node.get(id)!);
  const up = (order: number[]) => Math.round(pathCost(order, penalty, settings.endMode) * CLIMB_METERS_PER_MINUTE);
  const minutes = Math.round(pathCost(plain, buildFallbackMatrix(points, settings.mode).minutes, settings.endMode));
  const nodes = [0, ...plain, ...(settings.endMode === "return" && plain.length > 0 ? [0] : [])];

  return {
    high: { up: up(high), minutes: minutes + extraMinutes },
    plain: { up: up(plain), minutes },
    plainHeights: plainIds.join() === plan.orderIds.join() ? null : nodes.map((n) => heights.get(heightKey(points[n]))!),
  };
}
