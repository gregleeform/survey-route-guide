// Design Ref: §8.8 '꽉 차게 확대' — 인쇄 지도를 카카오 확대 단계 사이의 크기로도 확대하는 계산 (플랜 24, 순수 계산).
// 카카오 지도는 한 단계가 두 배라, 맞춤 함수에 맡기면 다음 단계에서 조금만 넘쳐도 앞 단계에서 멈춰 종이에 빈 곳이 남는다.
// 그래서 한 단계 더 가까운 곳에 지도를 칸의 ratio배(1 이상 2 미만) 크기로 그린 뒤 CSS로 칸에 맞게 줄인다.

import type { Coord } from "./types";

export type Padding = { top: number; right: number; bottom: number; left: number };
export type Size = { width: number; height: number };

/** 인쇄용 지도를 맞출 때의 여백 (px). 마커가 가장자리에 걸리지 않게 */
export const PAPER_PADDING: Padding = { top: 56, right: 40, bottom: 40, left: 40 };
/** 필지가 한 곳뿐이어도 지나치게 확대하지 않게 잡는 가장 좁은 범위 (m) */
export const MIN_SPAN_M = 400;
export const METERS_PER_DEGREE = 111_320;
/** 카카오 확대 단계 1의 화면 1px (m). 한 단계 멀어질 때마다 두 배가 된다 */
const LEVEL_1_MPP = 0.25;

export type Frame = { fit: [Coord, Coord]; widthM: number; heightM: number };

/** 점들을 담는 범위와 그 크기(m). 너무 좁으면 가운데에서 minSpanM까지 넓힌다 */
export function frame(points: readonly Coord[], minSpanM = 0): Frame {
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
export function fitScale(f: Frame, box: Size, padding: Padding): number {
  const width = Math.max(0, box.width - padding.left - padding.right);
  const height = Math.max(0, box.height - padding.top - padding.bottom);
  return Math.min(width / f.widthM, height / f.heightM);
}

export type PaperZoom = {
  /** 지도를 그릴 카카오 확대 단계 (1이 가장 가깝다) */
  level: number;
  /** 지도 칸의 몇 배 크기로 그려 줄여야 하는지 (1 이상 2 미만) */
  ratio: number;
  /** 종이(지도 칸)의 1px이 몇 m인지 = 그 단계의 1px × ratio */
  mpp: number;
  /** 지도의 가운데. 여백이 한쪽으로 치우치면 맞춘 범위가 여백을 뺀 곳 가운데에 오게 옮긴다 */
  center: Coord;
};

/** points가 지도 칸(view, px)의 여백 안을 꽉 채우는 확대. 좁으면 MIN_SPAN_M까지만 확대한다 */
export function paperZoom(points: readonly Coord[], view: Size, padding: Padding = PAPER_PADDING): PaperZoom {
  const f = frame(points, MIN_SPAN_M);
  const scale = fitScale(f, view, padding);
  const fitMpp = scale > 0 ? 1 / scale : LEVEL_1_MPP;
  // 맞춤 배율과 같거나 더 가까운 단계. 가장 가까운 1단계보다 더는 못 가므로 그때는 줄이지 않는다
  const level = Math.max(1, Math.floor(Math.log2(fitMpp / LEVEL_1_MPP) + 1e-9) + 1);
  const ratio = Math.max(1, fitMpp / (LEVEL_1_MPP * 2 ** (level - 1)));
  const mpp = LEVEL_1_MPP * 2 ** (level - 1) * ratio;
  const [sw, ne] = f.fit;
  const middle = { lat: (sw.lat + ne.lat) / 2, lng: (sw.lng + ne.lng) / 2 };
  const scaleX = METERS_PER_DEGREE * Math.cos((middle.lat * Math.PI) / 180);
  // 여백을 뺀 곳의 가운데가 지도 상자의 가운데에서 벗어난 만큼 (px)
  const [dx, dy] = [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2];
  return { level, ratio, mpp, center: { lat: middle.lat + (dy * mpp) / METERS_PER_DEGREE, lng: middle.lng - (dx * mpp) / scaleX } };
}
