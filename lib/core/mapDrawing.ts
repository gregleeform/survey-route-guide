// Design Ref: §8.7 지도 그리기 — 동선 계획을 지도에 그릴 모양으로 바꾼다.
// 지도 SDK를 모르는 순수 계산이다(위경도와 숫자만 주고받는다). 카카오 지도 코드는 이 결과를 그리기만 한다.

import { legPoints, type RoutePlan } from "./route";
import type { Coord, Parcel, RouteSettings } from "./types";

export type DrawnLine = {
  /** road: 길찾기 결과 구간(경로 좌표가 있으면 도로를 따라간다), estimated: 추정값 구간, walk: 도로 끝에서 필지까지 걸어서 */
  kind: "road" | "estimated" | "walk";
  points: Coord[];
};

export type RouteDrawing = {
  segments: DrawnLine[];
  /** 필지 id → 방문 순번 (1부터) */
  order: Record<string, number>;
  /** 지도를 맞출 범위: 방문하는 지점과 경로가 지나는 곳 */
  points: Coord[];
};

/** 경로를 솎을 때 허용하는 어긋남(미터). 지도를 가장 크게 봐도 도로를 벗어나 보이지 않을 만큼 작게 잡는다 (플랜 04-1에서 잰 값) */
export const PATH_TOLERANCE_M = 2;

const METERS_PER_DEGREE = 111_320;

/** 점 p에서 선분 a-b까지의 거리 (평면 좌표) */
function distanceToSegment(p: readonly number[], a: readonly number[], b: readonly number[]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/**
 * 경로 좌표를 솎는다(Douglas–Peucker): 선 모양이 허용 오차 넘게 달라지지 않는 점은 버리고, 처음과 끝은 남긴다.
 * 좌표는 소수 6자리(약 0.1m)로 줄인다. 응답 크기를 줄이려는 것이다.
 */
export function thinPath(path: readonly Coord[], toleranceMeters: number = PATH_TOLERANCE_M): Coord[] {
  const round = (p: Coord) => ({ lat: Number(p.lat.toFixed(6)), lng: Number(p.lng.toFixed(6)) });
  if (path.length <= 2) return path.map(round);
  // 한 구간은 좁은 범위라 위경도를 평면의 미터로 바꿔 잰다
  const scaleX = METERS_PER_DEGREE * Math.cos((path[0].lat * Math.PI) / 180);
  const flat = path.map((p) => [p.lng * scaleX, p.lat * METERS_PER_DEGREE]);
  const keep = new Set([0, path.length - 1]);
  const stack: [number, number][] = [[0, path.length - 1]];
  while (stack.length > 0) {
    const [i, j] = stack.pop()!;
    let farthest = -1;
    let distance = toleranceMeters;
    for (let k = i + 1; k < j; k++) {
      const d = distanceToSegment(flat[k], flat[i], flat[j]);
      if (d > distance) [farthest, distance] = [k, d];
    }
    if (farthest >= 0) {
      keep.add(farthest);
      stack.push([i, farthest], [farthest, j]);
    }
  }
  return path.filter((_, k) => keep.has(k)).map(round);
}

export function routeDrawing(settings: RouteSettings, plan: RoutePlan, parcels: readonly Parcel[]): RouteDrawing {
  const stops = legPoints(settings, plan, parcels);
  const segments = plan.legs.flatMap((leg, i): DrawnLine[] => {
    const direct = [stops[i], stops[i + 1]];
    if (leg.estimated) return [{ kind: "estimated", points: direct }];
    const line: DrawnLine = { kind: "road", points: leg.path ?? direct };
    // 차가 필지까지 못 가는 경우: 경로의 마지막 점이 도로 끝이다. 거기서 필지까지는 걷는 선으로 따로 그린다
    const roadEnd = leg.path?.at(-1);
    return leg.roadEndWalk && leg.to !== "origin" && roadEnd ? [line, { kind: "walk", points: [roadEnd, stops[i + 1]] }] : [line];
  });
  const order: Record<string, number> = {};
  plan.orderIds.forEach((id, i) => {
    order[id] = i + 1;
  });
  return { segments, order, points: [...stops, ...segments.flatMap((s) => s.points)] };
}
