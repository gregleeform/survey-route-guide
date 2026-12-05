// Design Ref: §8.7 지도 보기 — 결과 지도에서 경로가 먼저 보이게 하는 그리기 계산 (지도 SDK와 무관한 순수 계산).
// 면은 위경도 고리의 배열(바깥 고리, 그다음 구멍 고리)로 돌려준다. 카카오 Polygon과 Leaflet polygon이 그대로 받는다.

import polygonClipping, { type Geom, type Pair, type Polygon, type Ring } from "polygon-clipping";
import { thinPath } from "./mapDrawing";
import type { Coord } from "./types";

/** 흐린 면 하나: 고리들 (첫째가 바깥, 나머지는 구멍) */
export type DimPolygon = Coord[][];

/** 경로 양옆으로, 필지 · 출발지 둘레로 밝게 남기는 폭 (화면 px) */
export const BAND_PX = 32;

/** 띠를 만들기 전에 경로를 솎는 허용 오차 (화면 px) */
const SIMPLIFY_PX = 8;

/** 우리나라를 넉넉히 덮는 사각형 */
const WORLD = { south: 32, west: 123, north: 40, east: 133 };

const METERS_PER_DEGREE = 111_320;
/** 계산은 부산 부근의 평면 미터에서 한다. 좌표를 1m 단위로 맞춰 거의 겹치는 변 때문에 합치기가 깨지지 않게 한다(0.1m로는 깨졌다) */
const SCALE_X = METERS_PER_DEGREE * Math.cos((35.5 * Math.PI) / 180);
const snap = (v: number) => Math.round(v);
const flat = (p: Coord): Pair => [snap(p.lng * SCALE_X), snap(p.lat * METERS_PER_DEGREE)];
const back = ([x, y]: Pair): Coord => ({ lat: y / METERS_PER_DEGREE, lng: x / SCALE_X });

const CAP_STEPS = 4;
/** 가운데 c, 반지름 r의 호 (from부터 sweep만큼) */
const arc = ([x, y]: Pair, r: number, from: number, sweep: number, steps: number): Pair[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + (sweep * i) / steps;
    return [snap(x + r * Math.cos(a)), snap(y + r * Math.sin(a))] as Pair;
  });
const circle = (c: Pair, r: number): Polygon => [arc(c, r, 0.13, (Math.PI * 2 * 11) / 12, 11)];
/** 선분 a-b에서 r 안쪽 (양 끝이 둥근 띠) */
function capsule(a: Pair, b: Pair, r: number): Polygon {
  if (a[0] === b[0] && a[1] === b[1]) return circle(a, r);
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return [[...arc(b, r, angle - Math.PI / 2, Math.PI, CAP_STEPS), ...arc(a, r, angle + Math.PI / 2, Math.PI, CAP_STEPS)]];
}

const world = (): Polygon => {
  const { south, west, north, east } = WORLD;
  return [[{ lat: south, lng: west }, { lat: south, lng: east }, { lat: north, lng: east }, { lat: north, lng: west }].map(flat) as Ring];
};

/** 둘씩 짝지어 합쳐 올라간다. 한꺼번에 합치는 것보다 빠르고 덜 깨진다 */
function unite(shapes: Geom[]): Geom {
  let layer = shapes;
  while (layer.length > 1) {
    const next: Geom[] = [];
    for (let i = 0; i < layer.length; i += 2) next.push(i + 1 < layer.length ? polygonClipping.union(layer[i], layer[i + 1]) : layer[i]);
    layer = next;
  }
  return layer[0];
}

/**
 * 흐리게 덮을 면들: 우리나라를 덮는 사각형에서 경로 주변의 띠와 지점 둘레를 뺀다. 구멍은 서로 겹치지 않는다.
 * metersPerPixel은 지도의 확대 수준이다(띠는 화면에서 늘 같은 폭). 합치기에 실패하면 구멍 없이 전체를 흐리게 한다.
 */
export function dimPolygons(paths: readonly (readonly Coord[])[], spots: readonly Coord[], metersPerPixel: number): DimPolygon[] {
  const radius = BAND_PX * metersPerPixel;
  const bright: Polygon[] = spots.map((s) => circle(flat(s), radius));
  const seen = new Set<string>();
  for (const path of paths) {
    // 띠 폭에 비해 잔 굽이는 솎아 계산을 줄인다
    const points = thinPath(path, metersPerPixel * SIMPLIFY_PX).map(flat);
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const key = [a.join(), b.join()].sort().join("|"); // 같은 길을 오가는 선분은 한 번만
      if (seen.has(key)) continue;
      seen.add(key);
      bright.push(capsule(a, b, radius));
    }
  }
  const whole = [world().map((ring) => ring.map(back))];
  if (bright.length === 0) return whole;
  try {
    return polygonClipping.difference(world(), unite(bright)).map((polygon) => polygon.map((ring) => ring.map(back)));
  } catch {
    return whole;
  }
}

/** 지도 보기의 켜고 끈 상태. 화면에만 두고 저장하지 않는다 */
export type MapViews = { dim: boolean; zones: boolean; parking: boolean };
export const DEFAULT_VIEWS: MapViews = { dim: true, zones: true, parking: true };

/** 날짜 구역에서 필지 둘레로 두는 폭 (화면 px) */
export const ZONE_PX = 28;

/** 두 점으로 가는 방향의 왼쪽이면 양수 */
const cross = (o: Pair, a: Pair, b: Pair) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** 점들을 모두 감싸는 볼록 껍질 (Andrew의 방법) */
function hull(points: Pair[]): Pair[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Pair[]) => {
    const out: Pair[] = [];
    for (const p of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** 그날 필지를 감싸는 모서리 둥근 면(고리 하나). 필지가 하나면 원, 둘이면 길쭉한 모양이 된다. */
export function dayZone(points: readonly Coord[], metersPerPixel: number): Coord[] {
  if (points.length === 0) return [];
  return hull(points.flatMap((p) => arc(flat(p), ZONE_PX * metersPerPixel, 0, (Math.PI * 2 * 15) / 16, 15))).map(back);
}
