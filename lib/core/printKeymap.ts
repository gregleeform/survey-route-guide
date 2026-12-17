// Design Ref: §8.8 인쇄 지도 — 필지를 크게, 전체 동선은 왼쪽 위의 작은 지도로 (플랜 20).
// 지도 SDK를 모르는 순수 계산이다(위경도 · mm · 화면 px). 카카오 지도 코드는 이 결과를 그리기만 한다.

import type { Rect } from "./mapLabels";
import { fitScale, frame, METERS_PER_DEGREE, MIN_SPAN_M, PAPER_PADDING, type Frame, type Padding, type Size } from "./printScale";
import type { Coord } from "./types";

export { PAPER_PADDING, type Padding, type Size };

/** 큰 지도에 맞출 점만 맞춘 배율이 전체를 맞춘 배율의 이 배 이상일 때만 작은 지도를 넣는다 */
export const KEYMAP_RATIO = 4;
/** 작은 지도의 넓이와, 모양을 바꿀 수 있는 긴 쪽 · 짧은 쪽의 한계 (mm) */
export const KEYMAP_AREA_MM2 = 900;
export const KEYMAP_LONG_MM = 42;
export const KEYMAP_SHORT_MM = 18;
/** 작은 지도 둘레의 흰 띠 (px). 번호 · '출발지' 표시는 띠도 덮지 않는다 */
export const KEYMAP_BAND_PX = 4;
/** 큰 지도의 왼쪽 위 모서리에서 띄우는 거리 (mm) */
export const KEYMAP_INSET_MM = 2;
/** 작은 지도 그림 위의 제목("전체 동선") 한 줄의 높이 (mm) */
const LABEL_LINE_MM = 3.5;
/** 가운데에 맞췄을 때 작은 지도 둘레에 점 · 길이 이만큼은 떨어져 있어야 여백을 두지 않는다 (px) */
const CLEAR_PX = 10;
/** '출발지' 표시와 작은 지도 사이의 틈 (px) */
const SIGN_GAP_PX = 4;

export type PrintKeymap = {
  /** 작은 지도(그림)의 크기 (mm) */
  size: Size;
  /** 제목까지 담은 상자의 자리 (큰 지도 칸의 왼쪽 위에서, mm) */
  box: Size & { left: number; top: number };
  /** 큰 지도에서 비운 쪽(가릴 것이 없으면 비우지 않고 가운데에 맞춘다)과, 맞출 때의 여백 (px) */
  side: "none" | "top" | "left";
  padding: Padding;
  /** 큰 지도에 맞출 범위의 남서 · 북동 모서리 */
  fit: [Coord, Coord];
};

const PX_PER_MM = 96 / 25.4;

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

/** 여백만 두고 가운데에 맞췄을 때 점이나 길이 작은 지도(box, mm) 밑에 들어가는지 (인쇄 지도는 두 확대 단계 사이의 배율로도 그린다) */
function hidden(f: Frame, view: Size, box: Size & { left: number; top: number }, lines: readonly (readonly Coord[])[]): boolean {
  const mpp = 1 / fitScale(f, view, PAPER_PADDING);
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
  if (fitScale(close, view, PAPER_PADDING) < KEYMAP_RATIO * fitScale(whole, view, PAPER_PADDING)) return null;

  // 모양은 전체 범위의 가로 : 세로를 따른다. 넓이를 지키되 긴 쪽 · 짧은 쪽 한계 안에서
  const aspect = whole.widthM / whole.heightM || 0;
  const size: Size = {
    width: Math.round(clamp(Math.sqrt(KEYMAP_AREA_MM2 * aspect), KEYMAP_SHORT_MM, KEYMAP_LONG_MM)),
    height: Math.round(clamp(Math.sqrt(KEYMAP_AREA_MM2 / aspect), KEYMAP_SHORT_MM, KEYMAP_LONG_MM)),
  };
  const box = { left: KEYMAP_INSET_MM, top: KEYMAP_INSET_MM, width: size.width, height: size.height + LABEL_LINE_MM };
  const keymap = { size, box, fit: close.fit };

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
 * '출발지' 표시의 가운데 자리와 화살표 각도(동쪽 0도, 시계 방향). path는 1번에서 출발지까지의 첫 구간(화면 px),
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

/** 작은 지도의 이름표와 가리키는 것 사이의 틈 (px) */
const TAG_GAP_PX = 2;

export type TagSide = "above" | "below" | "right" | "left";

/**
 * 작은 지도 안의 이름표("큰 지도" · "출발지") 자리: sides 순서대로 anchor(가리키는 것) 옆을 보며, 상자(box) 안으로 당겨
 * anchor · obstacles(다른 것과 카카오 로고)와 겹치지 않는 첫 자리. 그런 곳이 없으면 가장 덜 겹치는 자리.
 */
export function tagSpot(anchor: Rect, tag: Size, box: Size, obstacles: readonly Rect[], sides: readonly TagSide[]): Rect {
  const middle = { x: (anchor.left + anchor.right) / 2, y: (anchor.top + anchor.bottom) / 2 };
  const over = (a: Rect, b: Rect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const place = (left: number, top: number): Rect => {
    const x = clamp(left, 0, box.width - tag.width);
    const y = clamp(top, 0, box.height - tag.height);
    return { left: x, top: y, right: x + tag.width, bottom: y + tag.height };
  };
  let best: { rect: Rect; overlap: number } | null = null;
  for (const side of sides) {
    // 가운데 맞춤 → 한쪽 끝 맞춤 → 다른 쪽 끝 맞춤
    const spots =
      side === "above" || side === "below"
        ? [middle.x - tag.width / 2, anchor.left, anchor.right - tag.width].map((x) => place(x, side === "below" ? anchor.bottom + TAG_GAP_PX : anchor.top - TAG_GAP_PX - tag.height))
        : [middle.y - tag.height / 2, anchor.top, anchor.bottom - tag.height].map((y) => place(side === "right" ? anchor.right + TAG_GAP_PX : anchor.left - TAG_GAP_PX - tag.width, y));
    for (const rect of spots) {
      const overlap = [anchor, ...obstacles].reduce((sum, o) => sum + over(rect, o), 0);
      if (overlap === 0) return rect;
      if (!best || overlap < best.overlap) best = { rect, overlap };
    }
  }
  return best!.rect;
}
