// Design Ref: §8.7 지도 그리기 — 동선 계획을 지도에 그릴 모양으로 바꾼다.
// 지도 SDK를 모르는 순수 계산이다(위경도와 숫자만 주고받는다). 카카오 지도 코드는 이 결과를 그리기만 한다.

import { straightDistanceKm } from "./distance";
import type { Crossing } from "./mapLanes";
import { legPoints, type RoutePlan } from "./route";
import { stepInfo } from "./stepView";
import { CLIMB_MIN_M, heightKey, legClimbs, type Heights } from "./terrain";
import type { Coord, Parcel, RouteSettings, TravelMode } from "./types";

export type DrawnLine = {
  /** road: 길찾기 결과 구간(경로 좌표가 있으면 도로를 따라간다), estimated: 추정값 구간, pending: 길찾기로 확인 중, walk: 도로 끝에서 필지까지 걸어서 */
  kind: "road" | "estimated" | "pending" | "walk";
  points: Coord[];
  /** 길찾기로 받은 도로 좌표를 따라간 선 (지점끼리 직선인 road와 가른다) */
  onRoad?: true;
};

export type RouteDrawing = {
  /** leg: 이 선이 속한 구간 번호 */
  segments: (DrawnLine & { leg: number })[];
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
  const segments = plan.legs.flatMap((leg, i): RouteDrawing["segments"] => {
    const direct = [stops[i], stops[i + 1]];
    const line = leg.estimated
      ? { kind: leg.pending ? ("pending" as const) : ("estimated" as const), points: direct, leg: i }
      : { kind: "road" as const, points: leg.path ?? direct, leg: i, ...(leg.path ? { onRoad: true as const } : {}) };
    // 차가 필지까지 못 가는 경우: 도로 끝(경로의 마지막 점, 길 좌표가 없으면 구간에 남은 도로 끝)에서 필지까지 걷는 선을 따로 그린다.
    // 둘 다 모르면 지어내지 않는다
    const roadEnd = (leg.estimated ? undefined : leg.path?.at(-1)) ?? leg.roadEndCoord;
    return leg.roadEndWalk && leg.to !== "origin" && roadEnd ? [line, { kind: "walk" as const, points: [roadEnd, stops[i + 1]], leg: i }] : [line];
  });
  const order: Record<string, number> = {};
  plan.orderIds.forEach((id, i) => {
    order[id] = i + 1;
  });
  return { segments, order, points: [...stops, ...segments.flatMap((s) => s.points)] };
}

// ── 색 ────────────────────────────────────────────────────────────────

/** 나누지 않은 동선의 경로선 · 마커 색: 이동 수단마다 다르게 */
export const MODE_COLORS = { car: "#2563eb", transit: "#16a34a", walk: "#7e22ce" } as const;
/** 여러 날로 나눈 동선의 날짜별 색: 밝기도 다른 짝 (파랑 · 주황). app/globals.css의 --day-1 · --day-2와 같다 */
export const DAY_COLORS = ["#1d4ed8", "#c2410c"] as const;

// ── 확대 단계에 맞춘 크기 ──────────────────────────────────────────────

export type MapScale = {
  /** 경로선 굵기, 흰 테두리까지의 굵기, 걷는 선 굵기 (화면 px) */
  line: number;
  casing: number;
  walk: number;
  /** 방향 화살표 크기 (화면 px) */
  arrow: number;
  /** 마커 · 번호 라벨의 확대 비율 */
  marker: number;
};

/** 화면 1px이 몇 미터인지(작을수록 가까이 본 것)에 따른 크기. 가까이서는 도로가 넓게 그려지므로 굵게, 멀리서는 겹치지 않게 가늘고 작게. 오가는 길이 나란한 두 줄로 들어갈 만큼 가늘다(플랜 26) */
const SCALES: readonly { upTo: number; scale: MapScale }[] = [
  { upTo: 1.5, scale: { line: 7, casing: 11, walk: 6, arrow: 15, marker: 1.1 } },
  { upTo: 12, scale: { line: 5, casing: 9, walk: 5, arrow: 13, marker: 1 } },
  { upTo: 48, scale: { line: 4, casing: 8, walk: 4, arrow: 11, marker: 0.9 } },
  { upTo: Infinity, scale: { line: 3.5, casing: 5.5, walk: 3, arrow: 9, marker: 0.8 } },
];

export function mapScale(metersPerPixel: number): MapScale {
  return (SCALES.find((s) => metersPerPixel <= s.upTo) ?? SCALES[SCALES.length - 1]).scale;
}

// ── 날짜별 그리기 ──────────────────────────────────────────────────────

/** fade: 구간 하나씩 보기에서 지난(done) · 남은(next) 구간 */
/** climb: 걸어서 오르는 선 (화살표 모양을 다르게 한다) */
export type MapLine = DrawnLine & { color: string; fade?: "done" | "next"; climb?: true };

/** 걸어서 오르는 구간의 "▲60m" 칩: 선의 가운데에 놓는다 */
export type ClimbChip = { point: Coord; rise: number; color: string; atParking?: true };

/** 차 세우는 곳: 필지 id, 도로 끝 좌표, 필지까지의 거리(m, 알 때만)와 걸어서 오르는 높이(10m 이상일 때만) */
export type Parking = { id: string; coord: Coord; meters?: number; rise?: number };

export type DaysDrawing = {
  /** 그리는 순서대로: 뒤의 선이 위에 온다 */
  lines: MapLine[];
  /** 필지 id → 마커에 적을 글(순번, 나눴으면 일차-순번)과 색. elevation = 해발(m, 알 때만) */
  labels: Record<string, { text: string; color: string; faded?: boolean; elevation?: number }>;
  /** 보이는 날의 오르막 칩 (10m 이상 걸어 오르는 구간) */
  climbs: ClimbChip[];
  /** 보이는 날의 차 세우는 곳 */
  parking: Parking[];
  /** 날짜별 필지 위치 (나눴을 때 구역을 그린다) */
  zones: { color: string; points: Coord[] }[];
  /** 꺼 둔 날의 필지 id (마커를 숨긴다) */
  hiddenIds: string[];
  /** 지도를 맞출 범위 */
  points: Coord[];
  /** 필지 가까이만 볼 때의 점: 보이는 필지 · 차 세우는 곳 · 걷는 선 · 필지 사이의 길 (출발지와 이어진 구간의 길은 뺀다. 인쇄 지도, 플랜 20) */
  near: Coord[];
  /** 그 가운데 필지 사이의 길 (선마다. 인쇄의 작은 지도가 덮는지 본다) */
  between: Coord[][];
  /** 지도에 보이는 필지와 출발지를 가리는 값. 이 값이 바뀔 때만 지도를 다시 맞춘다 */
  fitKey: string;
};

/** 선의 길이를 반으로 가르는 점 */
function halfway(points: readonly Coord[]): Coord {
  const lengths = points.slice(1).map((to, i) => straightDistanceKm(points[i], to));
  let rest = lengths.reduce((sum, l) => sum + l, 0) / 2;
  for (const [i, length] of lengths.entries()) {
    if (rest <= length && length > 0) {
      const t = rest / length;
      return { lat: points[i].lat + (points[i + 1].lat - points[i].lat) * t, lng: points[i].lng + (points[i + 1].lng - points[i].lng) * t };
    }
    rest -= length;
  }
  return points[0];
}

/**
 * 하루 또는 여러 날의 계획을 한 지도에 그릴 모양으로 만든다. 나누지 않았으면 계획 하나짜리 배열을 넘긴다.
 * color는 나누지 않았을 때의 색, topDay(0부터)는 선을 맨 위에 그릴 날, hiddenDays는 꺼 둔 날이다. heights를 주면 해발과 오르막을 함께 담는다.
 */
export function daysDrawing(
  settings: RouteSettings,
  plans: readonly RoutePlan[],
  parcels: readonly Parcel[],
  options: { color: string; topDay: number; hiddenDays: readonly number[]; step?: { day: number; index: number } | null; heights?: Heights },
): DaysDrawing {
  const split = plans.length > 1;
  const { step } = options;
  const info = step ? stepInfo(settings, plans[step.day], parcels, step.index) : null;
  const coordOf = new Map(parcels.flatMap((p) => (p.coord ? [[p.id, p.coord] as const] : [])));
  const days = plans.map((plan, day) => ({
    day,
    plan,
    color: split ? DAY_COLORS[day % DAY_COLORS.length] : options.color,
    // 구간 하나씩 보기에서는 그날만 그린다
    hidden: info ? day !== step!.day : options.hiddenDays.includes(day),
    drawing: routeDrawing(settings, plan, parcels),
  }));
  const shown = days.filter((d) => !d.hidden);
  const ordered = [...shown].sort((a, b) => Number(a.day === options.topDay) - Number(b.day === options.topDay));
  const heights: Heights = options.heights ?? new Map();
  const climbs: ClimbChip[] = [];
  /** 필지 id → P에서 걸어 오르는 높이 */
  const riseAtParking = new Map<string, number>();
  const lines = ordered.flatMap((d) => {
    const rises = legClimbs(settings, d.plan, parcels, heights);
    return d.drawing.segments.map((s): MapLine => {
      const fade = info && s.leg !== step!.index ? (s.leg < step!.index ? "done" : "next") : undefined;
      // 자차는 차 세우는 곳 → 필지의 걷는 선, 그 밖에는 그 구간의 선이 걷는 구간이다
      const walking = settings.mode === "car" ? s.kind === "walk" : s.kind !== "walk";
      const climb = rises[s.leg];
      const up = walking && climb.walked && climb.rise !== null && climb.rise >= CLIMB_MIN_M ? climb.rise : null;
      if (up !== null && settings.mode === "car") riseAtParking.set(d.plan.legs[s.leg].to, up);
      if (up !== null && !fade) climbs.push({ point: halfway(s.points), rise: up, color: d.color, ...(settings.mode === "car" ? { atParking: true as const } : {}) });
      return { kind: s.kind, points: s.points, ...(s.onRoad ? { onRoad: true as const } : {}), color: d.color, ...(fade ? { fade } : {}), ...(up !== null ? { climb: true as const } : {}) };
    });
  });
  // 지금 구간을 맨 위에 그린다
  if (info) lines.sort((a, b) => Number(!a.fade) - Number(!b.fade));
  const labels: DaysDrawing["labels"] = {};
  shown.forEach((d) =>
    d.plan.orderIds.forEach((id, i) => {
      const faded = info ? i + 1 !== info.toOrder && i + 1 !== info.fromOrder : undefined;
      const coord = coordOf.get(id);
      const elevation = coord ? heights.get(heightKey(coord)) : undefined;
      labels[id] = { text: split ? `${d.day + 1}-${i + 1}` : `${i + 1}`, color: d.color, ...(faded === undefined ? {} : { faded }), ...(typeof elevation === "number" ? { elevation } : {}) };
    }),
  );
  const parking = shown.flatMap((d) =>
    d.plan.legs.flatMap((l): Parking[] => (l.roadEndWalk && l.to !== "origin" && l.roadEndCoord
      ? [{ id: l.to, coord: l.roadEndCoord, ...(l.roadEndMeters !== undefined ? { meters: l.roadEndMeters } : {}), ...(riseAtParking.has(l.to) ? { rise: riseAtParking.get(l.to) } : {}) }]
      : [])),
  );
  const zones = split ? shown.map((d) => ({ color: d.color, points: d.plan.orderIds.flatMap((id) => coordOf.get(id) ?? []) })) : [];
  const points = info ? info.focus : shown.length > 0 ? shown.flatMap((d) => d.drawing.points) : [settings.origin.coord];
  const between = shown.flatMap((d) =>
    d.drawing.segments.flatMap((s) => {
      const { from, to } = d.plan.legs[s.leg];
      return s.kind === "walk" || (from !== "origin" && to !== "origin") ? [s.points] : [];
    }),
  );
  const near = [...shown.flatMap((d) => d.plan.orderIds.flatMap((id) => coordOf.get(id) ?? [])), ...parking.map((p) => p.coord), ...between.flat()];
  // 보이는 필지와 출발지가 같으면 같은 값: 순서를 바꿔 경로 모양이 달라져도 보던 위치를 지킨다. 구간 보기에서는 구간마다 다르다
  const { lat, lng } = settings.origin.coord;
  const fitKey = info ? `step:${step!.day}:${step!.index}:${info.from.name}>${info.to.name}` : `${lat},${lng}:${shown.flatMap((d) => d.plan.orderIds).sort().join()}`;
  return { lines, labels, climbs, parking, zones, hiddenIds: days.filter((d) => d.hidden).flatMap((d) => d.plan.orderIds), points, near, between, fitKey };
}

// ── 범례 ────────────────────────────────────────────────────────────────

export type LegendItem = { kind: DrawnLine["kind"]; label: string };

const ROAD_LABELS: Record<TravelMode, string> = { car: "도로를 따라간 길", transit: "대중교통 이동 (지점끼리 직선)", walk: "걸어서 이동 (지점끼리 직선)" };

/** 범례에 적을 선 모양: 그린 선에 실제로 있는 종류만, 늘 같은 차례로. 화면 범례와 종이 범례(플랜 10)가 함께 쓴다 */
export function legendItems(mode: TravelMode, lines: readonly DrawnLine[]): LegendItem[] {
  const all: LegendItem[] = [
    { kind: "road", label: ROAD_LABELS[mode] },
    { kind: "estimated", label: "추정값 (직선거리)" },
    { kind: "pending", label: "확인 중" },
    { kind: "walk", label: "도로 끝에서 걸어서" },
  ];
  return all.filter((item) => lines.some((line) => line.kind === item.kind));
}

// ── 진행 방향 화살표 ────────────────────────────────────────────────────

/** 화살표 사이의 화면 거리(px) */
export const ARROW_SPACING_PX = 90;
/** 화면에서 이보다 짧은 구간에는 화살표를 그리지 않는다(px) */
const MIN_ARROW_LINE_PX = 48;

export type Arrow = {
  point: Coord;
  /** 화면에서의 방향: 동쪽이 0도, 시계 방향(남쪽 90도) */
  angle: number;
};
export type Bounds = { south: number; north: number; west: number; east: number };

/** 엇갈리는 곳에서 이보다 가까운 아래 선의 화살표는 뺀다(px): 화살표는 늘 선보다 위에 보여, 위로 가는 선에 다른 방향이 찍힌다 */
const CROSSING_CLEAR_PX = 18;
/** 하나뿐인 화살표를 옮길 때 살피는 간격(px) */
const NUDGE_PX = 2;

type Piece = { from: Coord; to: Coord; length: number; angle: number };

/** 선을 이루는 조각마다의 화면 길이와 방향 */
function piecesOf(points: readonly Coord[], metersPerPixel: number): Piece[] {
  const scaleX = METERS_PER_DEGREE * Math.cos((points[0].lat * Math.PI) / 180);
  return points.slice(1).map((to, i) => {
    const from = points[i];
    const east = (to.lng - from.lng) * scaleX;
    const north = (to.lat - from.lat) * METERS_PER_DEGREE;
    return { from, to, length: Math.hypot(east, north) / metersPerPixel, angle: (Math.atan2(-north, east) * 180) / Math.PI };
  });
}

/** 선의 처음에서 화면 거리 at에 놓을 화살표들 (at은 작은 것부터) */
function arrowsAt(pieces: readonly Piece[], at: readonly number[]): Arrow[] {
  const arrows: Arrow[] = [];
  let passed = 0;
  let k = 0;
  for (const p of pieces) {
    for (; p.length > 0 && k < at.length && at[k] <= passed + p.length; k++) {
      const t = (at[k] - passed) / p.length;
      arrows.push({ point: { lat: p.from.lat + (p.to.lat - p.from.lat) * t, lng: p.from.lng + (p.to.lng - p.from.lng) * t }, angle: p.angle });
    }
    passed += p.length;
  }
  return arrows;
}

/** 선을 따라 화면 거리로 일정한 간격마다 화살표의 위치와 방향을 구한다. metersPerPixel은 지도의 확대 수준이다 */
export function arrowsAlong(points: readonly Coord[], metersPerPixel: number): Arrow[] {
  if (points.length < 2 || !(metersPerPixel > 0)) return [];
  const pieces = piecesOf(points, metersPerPixel);
  const total = pieces.reduce((sum, p) => sum + p.length, 0);
  if (total < MIN_ARROW_LINE_PX) return [];
  // 선이 간격보다 짧으면 가운데에 하나, 길면 간격의 절반부터 간격마다
  const at: number[] = [];
  for (let next = total < ARROW_SPACING_PX ? total / 2 : ARROW_SPACING_PX / 2; next < total; next += ARROW_SPACING_PX) at.push(next);
  return arrowsAt(pieces, at);
}

/** 엇갈리는 자리(spots)에 걸린 화살표를 뺀다. 모두 빠지면 하나를 가장 가까운 빈 자리(없으면 가장 덜 걸리는 자리)로 옮겨 남긴다 */
function clearOf(arrows: readonly Arrow[], spots: readonly Coord[], points: readonly Coord[], metersPerPixel: number): readonly Arrow[] {
  const px = (a: Coord, b: Coord) => (straightDistanceKm(a, b) * 1000) / metersPerPixel;
  const room = (a: Arrow) => Math.min(...spots.map((s) => px(a.point, s)));
  const kept = arrows.filter((a) => room(a) >= CROSSING_CLEAR_PX);
  if (kept.length > 0 || arrows.length === 0) return kept;
  const pieces = piecesOf(points, metersPerPixel);
  const total = pieces.reduce((sum, p) => sum + p.length, 0);
  const places = arrowsAt(pieces, Array.from({ length: Math.floor(total / NUDGE_PX) }, (_, i) => (i + 0.5) * NUDGE_PX));
  const free = places.filter((a) => room(a) >= CROSSING_CLEAR_PX);
  const home = arrows[Math.floor(arrows.length / 2)].point;
  if (free.length > 0) return [free.reduce((best, a) => (px(a.point, home) < px(best.point, home) ? a : best))];
  return [places.reduce((best, a) => (room(a) > room(best) ? a : best))];
}

/**
 * 지도에 놓을 화살표: 길찾기 구간과 걸어 오르는 선에, 선의 색과 함께. bounds를 주면 그 안의 것만(가까이 확대했을 때 화면 밖까지 만들지 않는다).
 * crossings를 주면 엇갈리는 자리에 걸린 아래 선의 화살표를 치운다(같은 lines로 찾은 것이어야 한다)
 */
export function routeArrows(lines: readonly MapLine[], metersPerPixel: number, bounds?: Bounds, crossings: readonly Crossing[] = []): (Arrow & { color: string; climb?: true })[] {
  const inside = (p: Coord) => !bounds || (p.lat >= bounds.south && p.lat <= bounds.north && p.lng >= bounds.west && p.lng <= bounds.east);
  return lines
    .filter((l) => l.kind === "road" || l.climb)
    .flatMap((l) => {
      const all = arrowsAlong(l.points, metersPerPixel);
      const spots = crossings.filter((c) => c.under === l).map((c) => c.at);
      const arrows = spots.length > 0 ? clearOf(all, spots, l.points, metersPerPixel) : all;
      return arrows.filter((a) => inside(a.point)).map((a) => ({ ...a, color: l.color, ...(l.climb ? { climb: true as const } : {}) }));
    });
}
