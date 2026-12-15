// Design Ref: §8.8 인쇄 지도 — 필지를 크게, 전체 동선은 왼쪽 위의 작은 지도로 (플랜 20).
// 지도 SDK를 모르는 순수 계산이다(위경도 · mm · 화면 px). 카카오 지도 코드는 이 결과를 그리기만 한다.

import type { Rect } from "./mapLabels";
import type { Coord } from "./types";

/** 큰 지도에 맞출 점만 맞춘 것이 전체를 맞춘 것보다 이 단계(카카오 확대 단계, 한 단계가 두 배) 이상 확대될 때만 작은 지도를 넣는다 */
export const KEYMAP_LEVELS = 2;
/** 작은 지도의 넓이와, 모양을 바꿀 수 있는 긴 쪽 · 짧은 쪽의 한계 (mm) */
export const KEYMAP_AREA_MM2 = 900;
export const KEYMAP_LONG_MM = 42;
export const KEYMAP_SHORT_MM = 18;
/** 큰 지도의 왼쪽 위 모서리에서 띄우는 거리 (mm) */
export const KEYMAP_INSET_MM = 2;
/** 이름표 한 줄의 높이와, 긴 이름표("전체 동선 · 네모 = 큰 지도")가 들어가는 너비 (mm) */
const LABEL_LINE_MM = 3.5;
const FULL_LABEL_MM = 36;
/** 가운데에 맞췄을 때 작은 지도 둘레에 점 · 길이 이만큼은 떨어져 있어야 여백을 두지 않는다 (px) */
const CLEAR_PX = 10;
/** '출발지 쪽' 표시와 작은 지도 사이의 틈 (px) */
const SIGN_GAP_PX = 4;

export type Padding = { top: number; right: number; bottom: number; left: number };
/** 인쇄용 지도를 맞출 때의 여백 (px). 마커가 가장자리에 걸리지 않게 */
export const PAPER_PADDING: Padding = { top: 56, right: 40, bottom: 40, left: 40 };

export type Size = { width: number; height: number };

export type PrintKeymap = {
  /** 작은 지도(그림)의 크기 (mm) */
  size: Size;
  /** 그림 위의 이름표를 길게 쓸 수 있는지 (좁으면 "전체 동선"만) */
  fullLabel: boolean;
  /** 이름표까지 담은 상자의 자리 (큰 지도 칸의 왼쪽 위에서, mm) */
  box: Size & { left: number; top: number };
  /** 큰 지도에서 비운 쪽(가릴 것이 없으면 비우지 않고 가운데에 맞춘다)과, 맞출 때의 여백 (px) */
  side: "none" | "top" | "left";
  padding: Padding;
  /** 큰 지도에 맞출 범위의 남서 · 북동 모서리 */
  fit: [Coord, Coord];
};

const PX_PER_MM = 96 / 25.4;
const METERS_PER_DEGREE = 111_320;
/** 필지가 한 곳뿐이어도 지나치게 확대하지 않게 잡는 가장 좁은 범위 (m) */
const MIN_SPAN_M = 400;
/** 카카오 확대 단계 1의 화면 1px (m) */
const LEVEL_1_MPP = 0.25;

type Frame = { fit: [Coord, Coord]; widthM: number; heightM: number };

/** 점들을 담는 범위와 그 크기(m). 너무 좁으면 가운데에서 minSpanM까지 넓힌다 */
function frame(points: readonly Coord[], minSpanM = 0): Frame {
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const [south, north, west, east] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const lat = (south + north) / 2;
  const lng = (west + east) / 2;
  const scaleX = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  const widthM = Math.max((east - west) * scaleX, minSpanM);
  const heightM = Math.max((north - south) * METERS_PER_DEGREE, minSpanM);
  const [halfLat, halfLng] = [heightM / 2 / METERS_PER_DEGREE, widthM / 2 / scaleX];
  return { fit: [{ lat: lat - halfLat, lng: lng - halfLng }, { lat: lat + halfLat, lng: lng + halfLng }], widthM, heightM };
}

/** 범위가 여백을 뺀 지도 상자(px)에 들어갈 때의 배율 (px/m). 자리가 없으면 0 */
function fitScale(f: Frame, box: Size, padding: Padding): number {
  const width = Math.max(0, box.width - padding.left - padding.right);
  const height = Math.max(0, box.height - padding.top - padding.bottom);
  return Math.min(width / f.widthM, height / f.heightM);
}

/** 그 배율을 담는 카카오 확대 단계 (1이 가장 가깝다) */
const levelOf = (scale: number) => Math.max(1, Math.ceil(Math.log2(1 / scale / LEVEL_1_MPP)) + 1);

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

type Point = { x: number; y: number };

const inside = (p: Point, r: Rect) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** 선분 a-b가 네모 안에 처음 들어가는 자리(0~1). 지나지 않으면 Infinity */
function entryAt(a: Point, b: Point, r: Rect): number {
  let [from, to] = [0, 1];
  for (const [p, d, min, max] of [[a.x, b.x - a.x, r.left, r.right], [a.y, b.y - a.y, r.top, r.bottom]]) {
    if (d === 0) {
      if (p <= min || p >= max) return Infinity;
    } else {
      const [t0, t1] = [(min - p) / d, (max - p) / d].sort((x, y) => x - y);
      [from, to] = [Math.max(from, t0), Math.min(to, t1)];
    }
  }
  return from < to ? from : Infinity;
}

/** 여백만 두고 가운데에 맞췄을 때 점이나 길이 작은 지도(box, mm) 밑에 들어가는지. 카카오 지도는 확대 단계가 두 배씩이라 그 단계로 셈한다 */
function hidden(f: Frame, view: Size, box: Size & { left: number; top: number }, lines: readonly (readonly Coord[])[]): boolean {
  // 단계가 갈리는 경계에서는 더 크게 보이는 쪽(가장자리로 더 밀리는 쪽)으로 본다
  const mpp = LEVEL_1_MPP * 2 ** (levelOf(fitScale(f, view, PAPER_PADDING) * 1.04) - 1);
  const [sw, ne] = f.fit;
  const center = { lat: (sw.lat + ne.lat) / 2, lng: (sw.lng + ne.lng) / 2 };
  const scaleX = METERS_PER_DEGREE * Math.cos((center.lat * Math.PI) / 180);
  const mid = { x: (PAPER_PADDING.left + view.width - PAPER_PADDING.right) / 2, y: (PAPER_PADDING.top + view.height - PAPER_PADDING.bottom) / 2 };
  const screen = (c: Coord): Point => ({ x: mid.x + ((c.lng - center.lng) * scaleX) / mpp, y: mid.y - ((c.lat - center.lat) * METERS_PER_DEGREE) / mpp });
  const area: Rect = { left: 0, top: 0, right: (box.left + box.width) * PX_PER_MM + CLEAR_PX, bottom: (box.top + box.height) * PX_PER_MM + CLEAR_PX };
  return lines.some((line) => {
    const points = line.map(screen);
    return points.some((p, i) => inside(p, area) || (i > 0 && entryAt(points[i - 1], p, area) !== Infinity));
  });
}

/**
 * 작은 지도를 넣을지와 그 자리. all은 전체 동선의 점, near는 큰 지도에 맞출 점(필지 · P · 걷는 선 · 필지 사이의 길), map은 큰 지도 칸(mm),
 * paths는 필지 사이의 길(작은 지도가 덮는지 본다). 필요 없으면 null이고, 큰 지도는 지금처럼 전체를 맞춘다.
 */
export function printKeymap(all: readonly Coord[], near: readonly Coord[], map: Size, paths: readonly (readonly Coord[])[] = []): PrintKeymap | null {
  if (all.length === 0 || near.length === 0) return null;
  const view: Size = { width: map.width * PX_PER_MM, height: map.height * PX_PER_MM };
  const whole = frame(all);
  const close = frame(near, MIN_SPAN_M);
  if (levelOf(fitScale(whole, view, PAPER_PADDING)) - levelOf(fitScale(close, view, PAPER_PADDING)) < KEYMAP_LEVELS) return null;

  // 모양은 전체 범위의 가로 : 세로를 따른다. 넓이를 지키되 긴 쪽 · 짧은 쪽 한계 안에서
  const aspect = whole.widthM / whole.heightM || 0;
  const size: Size = {
    width: Math.round(clamp(Math.sqrt(KEYMAP_AREA_MM2 * aspect), KEYMAP_SHORT_MM, KEYMAP_LONG_MM)),
    height: Math.round(clamp(Math.sqrt(KEYMAP_AREA_MM2 / aspect), KEYMAP_SHORT_MM, KEYMAP_LONG_MM)),
  };
  const fullLabel = size.width >= FULL_LABEL_MM;
  const box = { left: KEYMAP_INSET_MM, top: KEYMAP_INSET_MM, width: size.width, height: size.height + LABEL_LINE_MM };
  const keymap = { size, fullLabel, box, fit: close.fit };

  // 가운데에 맞춰도 작은 지도가 덮는 것이 없으면 그대로 둔다 (한 쪽을 비우면 필지와 길이 치우친다)
  if (!hidden(close, view, box, [...near.map((p) => [p]), ...paths])) return { ...keymap, side: "none", padding: PAPER_PADDING };

  // 위나 왼쪽 한 쪽만 비운다: 큰 지도가 덜 작아지는 쪽, 같으면 위
  const top: Padding = { ...PAPER_PADDING, top: PAPER_PADDING.top + Math.ceil((box.top + box.height) * PX_PER_MM) };
  const left: Padding = { ...PAPER_PADDING, left: PAPER_PADDING.left + Math.ceil((box.left + box.width) * PX_PER_MM) };
  const side = fitScale(close, view, top) >= fitScale(close, view, left) ? "top" : "left";
  return { ...keymap, side, padding: side === "top" ? top : left };
}

/** 안쪽 점 a에서 바깥 점 b로 가는 선분이 area의 가장자리를 지나는 자리(0~1) */
function exitAt(a: Point, b: Point, area: Rect): number {
  const reach = (from: number, to: number, min: number, max: number) => (to > max ? (max - from) / (to - from) : to < min ? (min - from) / (to - from) : 1);
  return Math.max(0, Math.min(reach(a.x, b.x, area.left, area.right), reach(a.y, b.y, area.top, area.bottom)));
}

/**
 * '출발지 쪽' 표시의 가운데 자리와 화살표 각도(동쪽 0도, 시계 방향). path는 1번에서 출발지까지의 첫 구간(화면 px),
 * box는 지도 상자, sign은 표시 크기다. 길이 안 보이게 되는 곳(지도 밖으로 나가거나 작은 지도 밑으로 들어가는 곳)에 둔다.
 * 출발지가 지도 안에 보이면 없다. blocked(작은 지도 등)는 덮지도 겹치지도 않는다.
 */
export function originSign(path: readonly Point[], box: Size, sign: Size, blocked: readonly Rect[]): (Point & { angle: number }) | null {
  const origin = path.at(-1);
  const whole = { left: 0, top: 0, right: box.width, bottom: box.height };
  if (!origin || (inside(origin, whole) && !blocked.some((r) => inside(origin, r)))) return null;
  // 표시의 가운데가 다닐 수 있는 범위와, 막힌 자리를 표시 크기만큼 넓힌 것
  const area = { left: sign.width / 2, top: sign.height / 2, right: box.width - sign.width / 2, bottom: box.height - sign.height / 2 };
  const [dx, dy] = [sign.width / 2 + SIGN_GAP_PX, sign.height / 2 + SIGN_GAP_PX];
  const keepOut = blocked.map((r) => ({ left: r.left - dx, top: r.top - dy, right: r.right + dx, bottom: r.bottom + dy }));
  const free = (p: Point) => keepOut.every((r) => p.x <= r.left || p.x >= r.right || p.y <= r.top || p.y >= r.bottom);

  let spot: Point = { x: clamp(path[0].x, area.left, area.right), y: clamp(path[0].y, area.top, area.bottom) };
  if (inside(path[0], area) && free(path[0])) {
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]];
      const out = inside(b, area) ? Infinity : exitAt(a, b, area);
      const under = blocked.map((r) => entryAt(a, b, r));
      const t = Math.min(out, ...under);
      if (t === Infinity) continue;
      spot = lerp(a, b, t);
      // 작은 지도 밑으로 들어가는 자리면, 들어가는 변의 바깥에 붙인다
      const r = t < out ? blocked[under.indexOf(t)] : null;
      if (r) spot = beside(spot, r, dx, dy);
      spot = { x: clamp(spot.x, area.left, area.right), y: clamp(spot.y, area.top, area.bottom) };
      break;
    }
  }
  if (!free(spot)) spot = nearestFree(spot, area, free);
  return { ...spot, angle: (Math.atan2(origin.y - spot.y, origin.x - spot.x) * 180) / Math.PI };
}

/** 네모 r의 가장자리에 있는 점을, 그 변의 바깥으로 (dx, dy)만큼 띄운다 */
function beside(p: Point, r: Rect, dx: number, dy: number): Point {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
  if (near(p.y, r.bottom)) return { x: p.x, y: r.bottom + dy };
  if (near(p.x, r.right)) return { x: r.right + dx, y: p.y };
  if (near(p.y, r.top)) return { x: p.x, y: r.top - dy };
  return { x: r.left - dx, y: p.y };
}

/** 가장자리를 한 바퀴의 길이로 펴서, 주어진 자리에서 가까운 빈 곳을 찾는다 (없으면 그대로) */
function nearestFree(from: Point, area: Rect, free: (p: Point) => boolean): Point {
  const [w, h] = [area.right - area.left, area.bottom - area.top];
  const around = 2 * (w + h);
  const start = from.y <= area.top ? from.x - area.left : from.x >= area.right ? w + from.y - area.top : from.y >= area.bottom ? w + h + area.right - from.x : 2 * w + h + area.bottom - from.y;
  const pointAt = (length: number): Point => {
    const l = ((length % around) + around) % around;
    if (l <= w) return { x: area.left + l, y: area.top };
    if (l <= w + h) return { x: area.right, y: area.top + l - w };
    if (l <= 2 * w + h) return { x: area.right - (l - w - h), y: area.bottom };
    return { x: area.left, y: area.bottom - (l - 2 * w - h) };
  };
  for (let step = 0; step <= around / 2; step += 4) {
    const found = [pointAt(start + step), pointAt(start - step)].find(free);
    if (found) return found;
  }
  return from;
}
