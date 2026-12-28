// Design Ref: §8.7 겹친 경로 풀기 — 오가는 길은 나란히 두 줄로, 엇갈리는 곳은 나중에 가는 길을 위로 (지도 SDK와 무관한 순수 계산).
// 길이는 모두 화면 px이고, 위경도와 1px당 m만 주고받는다. 확대 단계가 바뀌면 다시 계산한다.

import { thinPath, type MapLine } from "./mapDrawing";
import type { Coord } from "./types";

/** 가는 방향의 오른쪽으로 비키는 거리 (px). 오가는 두 줄은 이 두 배만큼 떨어진다 */
const LANE_PX = 5;
/** 비키기 전에 다듬는 굴곡의 크기 (px). 다듬지 않으면 구불거리는 길에서 두 줄이 엉킨다 */
const SMOOTH_PX = 3.5;
/** 처음과 끝에서 원래 자리로 모으는 길이 (px) */
const TAPER_PX = 14;
/**
 * 엇갈리는 곳에서 위로 가는 선을 덧그리는 토막의 반 길이 (px). 지도의 선은 끝이 둥글어 굵기의 반만큼 더 나간다.
 * 색선이 흰 테두리의 둥근 끝을 덮어야 선이 끊겨 보이지 않고, 그림자는 테두리보다 짧아야 옆으로만 보인다
 */
const PIECE_PX = { shadow: 10, casing: 13, line: 20 };
/** 두 선이 함께 쓰는 끝점(필지 · 출발지) 둘레의 이만큼은 엇갈림으로 보지 않는다 (px) */
const SHARED_END_PX = 20;
/** 같은 두 선이 이보다 가까이서 또 엇갈리면 하나로 본다 (px) */
const SAME_SPOT_PX = 16;
/** 이보다 얕게(약 25도) 만나면 엇갈림으로 보지 않는다 */
const MIN_CROSS_SIN = 0.42;

const METERS_PER_DEGREE = 111_320;
type Point = readonly [number, number];

/** 위경도 ↔ 평면 px (오른쪽 · 아래가 +) */
function plane(origin: Coord, metersPerPixel: number) {
  const y = METERS_PER_DEGREE / metersPerPixel;
  const x = y * Math.cos((origin.lat * Math.PI) / 180);
  return {
    flat: (c: Coord): Point => [(c.lng - origin.lng) * x, (origin.lat - c.lat) * y],
    back: ([px, py]: Point): Coord => ({ lat: origin.lat - py / y, lng: origin.lng + px / x }),
  };
}
const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** 시작에서 각 점까지의 길이 */
const lengthsOf = (points: readonly Point[]) => points.reduce<number[]>((sum, p, i) => [...sum, i === 0 ? 0 : sum[i - 1] + gap(points[i - 1], p)], []);

/** 길이 at의 자리에 점을 하나 더한다 (이미 점이 있으면 그대로) */
function withPointAt(points: readonly Point[], at: number): readonly Point[] {
  const lengths = lengthsOf(points);
  const i = lengths.findIndex((l) => l >= at);
  if (i <= 0 || lengths[i] - at < 0.5 || at - lengths[i - 1] < 0.5) return points;
  return [...points.slice(0, i), between(points[i - 1], points[i], (at - lengths[i - 1]) / (lengths[i] - lengths[i - 1])), ...points.slice(i)];
}

/** 선을 가는 방향의 오른쪽으로 비킨다. 처음과 끝은 원래 자리다. 한 점이나 다름없는 선은 null */
function shifted(path: readonly Point[]): Point[] | null {
  let points: readonly Point[] = path.filter((p, i) => i === 0 || gap(p, path[i - 1]) > 0.01);
  const total = lengthsOf(points).at(-1) ?? 0;
  if (points.length < 2 || total <= 1) return null;
  for (const at of total > TAPER_PX * 2 ? [TAPER_PX, total - TAPER_PX] : [total / 2]) points = withPointAt(points, at);
  const lengths = lengthsOf(points);
  const rights = points.slice(1).map((b, i): Point => {
    const length = gap(points[i], b);
    return [-(b[1] - points[i][1]) / length, (b[0] - points[i][0]) / length];
  });
  return points.flatMap((p, i): Point[] => {
    const by = LANE_PX * Math.min(1, lengths[i] / TAPER_PX, (lengths[lengths.length - 1] - lengths[i]) / TAPER_PX);
    const [u, v] = [rights[i - 1] ?? rights[i], rights[i] ?? rights[i - 1]];
    const move = ([x, y]: Point, d: number): Point => [p[0] + x * d, p[1] + y * d];
    const cos = u[0] * v[0] + u[1] * v[1];
    // 크게 꺾이는 모퉁이는 모서리를 잘라 두 점으로 잇는다 (한 점으로 이으면 멀리 튀어 나간다)
    return cos < 0.2 ? [move(u, by), move(v, by)] : [move([u[0] + v[0], u[1] + v[1]], by / (1 + cos))];
  });
}

/** 도로를 따라간 선을 가는 방향의 오른쪽으로 비킨다. 갔던 길을 되돌아오면 두 줄로 갈라진다. 지점끼리 직선인 선은 그대로 */
export function laneLines(lines: readonly MapLine[], metersPerPixel: number): MapLine[] {
  return lines.map((line) => {
    if (!line.onRoad || line.points.length < 2) return line;
    const { flat, back } = plane(line.points[0], metersPerPixel);
    const moved = shifted(thinPath(line.points, SMOOTH_PX * metersPerPixel).map(flat));
    return moved ? { ...line, points: [line.points[0], ...moved.slice(1, -1).map(back), line.points[line.points.length - 1]] } : line;
  });
}

/** 두 선이 엇갈리는 곳: over가 위로 지나간다. pieces는 덧그릴 over의 토막 (아래부터 그림자 · 흰 테두리 · 색선) */
export type Crossing = { over: MapLine; under: MapLine; at: Coord; pieces: Record<keyof typeof PIECE_PX, Coord[]> };

/** 선 위의 자리(i번째 조각의 t)에서 앞뒤로 reach만큼 잘라 낸 토막 */
function pieceAround(points: readonly Point[], i: number, t: number, reach: number): Point[] {
  const at = between(points[i], points[i + 1], t);
  const walk = (from: number, step: 1 | -1): Point[] => {
    const out: Point[] = [];
    let [last, rest] = [at, reach];
    for (let k = from; k >= 0 && k < points.length; k += step) {
      const length = gap(last, points[k]);
      if (length >= rest) return [...out, between(last, points[k], rest / length)];
      out.push(points[k]);
      [last, rest] = [points[k], rest - length];
    }
    return out;
  };
  return [...walk(i, -1).reverse(), at, ...walk(i + 1, 1)];
}

/**
 * 길찾기 실선끼리 엇갈리는 곳을 위로 갈 선의 차례대로 찾는다. 위로 가는 선은 뒤에 그리는 선이다(같은 날은 나중 구간, 다른 날끼리는 고른 날).
 * 구간 하나씩 보기(fade가 있음)에서는 지금 구간이 늘 맨 위라 찾지 않는다.
 */
export function lineCrossings(lines: readonly MapLine[], metersPerPixel: number): Crossing[] {
  const first = lines[0]?.points[0];
  if (!first || lines.some((l) => l.fade)) return [];
  const { flat, back } = plane(first, metersPerPixel);
  const drawn = lines.filter((l) => l.kind === "road" && l.points.length > 1).map((line) => {
    const points = line.points.map(flat);
    const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
    return { line, points, ends: [points[0], points[points.length - 1]], box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] };
  });
  const found: Crossing[] = [];
  drawn.forEach((over, b) => {
    for (const under of drawn.slice(0, b)) {
      const [west, east, north, south] = under.box;
      if (over.box[0] > east || over.box[1] < west || over.box[2] > south || over.box[3] < north) continue;
      const shared = under.ends.filter((e) => over.ends.some((o) => gap(e, o) < 1));
      const spots: Point[] = [];
      for (let j = 1; j < over.points.length; j++) {
        const [u, v] = [over.points[j - 1], over.points[j]];
        if (Math.min(u[0], v[0]) > east || Math.max(u[0], v[0]) < west || Math.min(u[1], v[1]) > south || Math.max(u[1], v[1]) < north) continue;
        const [bx, by] = [v[0] - u[0], v[1] - u[1]];
        for (let i = 1; i < under.points.length; i++) {
          const [p, q] = [under.points[i - 1], under.points[i]];
          const [ax, ay] = [q[0] - p[0], q[1] - p[1]];
          const cross = bx * ay - by * ax;
          if (Math.abs(cross) <= MIN_CROSS_SIN * Math.hypot(ax, ay) * Math.hypot(bx, by)) continue;
          const t = ((p[0] - u[0]) * ay - (p[1] - u[1]) * ax) / cross;
          const s = ((p[0] - u[0]) * by - (p[1] - u[1]) * bx) / cross;
          if (t < 0 || t > 1 || s < 0 || s > 1) continue;
          const at = between(u, v, t);
          if (shared.some((e) => gap(e, at) < SHARED_END_PX) || spots.some((e) => gap(e, at) < SAME_SPOT_PX)) continue;
          spots.push(at);
          const piece = (reach: number) => pieceAround(over.points, j - 1, t, reach).map(back);
          found.push({ over: over.line, under: under.line, at: back(at), pieces: { shadow: piece(PIECE_PX.shadow), casing: piece(PIECE_PX.casing), line: piece(PIECE_PX.line) } });
        }
      }
    }
  });
  return found;
}
