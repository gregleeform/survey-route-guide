// Design Ref: §8.8 A4 한 장 인쇄 — 필지 수와 방향에서 지도 칸 · 표 줄 높이를 정하는 계산 (순수 계산, 단위 mm)

import { CLIMB_MIN_M } from "./terrain";

export type Orientation = "landscape" | "portrait";

/** A4 종이와 인쇄 여백 (mm) */
export const A4: Record<Orientation, { width: number; height: number }> = {
  landscape: { width: 297, height: 210 },
  portrait: { width: 210, height: 297 },
};
export const MARGIN_MM = 8;

/** A4에서 여백을 뺀 인쇄 영역 (넘쳐서 둘째 장이 생기지 않게 긴 쪽 · 짧은 쪽 가운데 하나는 1mm 덜 쓴다) */
export const PAPER: Record<Orientation, { width: number; height: number }> = {
  landscape: { width: 281, height: 193 },
  portrait: { width: 194, height: 280 },
};

export type PrintLayout = {
  headerMm: number;
  footerMm: number;
  /** 머리 · 고도 띠 · 꼬리를 뺀 몸통 높이 */
  bodyMm: number;
  /** 몸통 아래의 고도 띠 높이 (해발을 모르면 0) */
  stripMm: number;
  map: { width: number; height: number };
  /** 지도와 표 사이, 세로형의 범례 줄 높이 */
  gapMm: number;
  legendMm: number;
  tableWidthMm: number;
  headRowMm: number;
  rowMm: number;
  /** 표 글자 크기 (pt) */
  fontPt: number;
};

/** 자차 인쇄물 머리 오른쪽의 내비 목록 QR 한 변 (둘레 흰 칸 포함). 주소를 뺀 30곳 링크의 한 칸은 걸어 들어가는 필지가 5곳 중 1곳 이하면 0.3mm 이상, 더 많으면 0.25mm까지 줄어든다 (플랜 11-3 · 11-6, DESIGN 3.4) */
export const PRINT_QR_MM = 22;
/** 종이 아래의 고도 띠 높이 (플랜 18-5) */
export const PRINT_STRIP_MM = 14;

const HEAD_ROW = 6;
const MAX_ROW = 8;
const MAX_PORTRAIT_MAP = 150;
const floor1 = (v: number) => Math.floor(v * 10) / 10;

/** count: 필지 수. 표는 머리글 · 출발지 · 필지 줄이다. qr: 머리에 내비 목록 QR을 넣는다(자차), strip: 아래에 고도 띠를 넣는다 — 그만큼 몸통이 줄어든다 */
export function printLayout(count: number, orientation: Orientation, qr = false, strip = false): PrintLayout {
  const page = PAPER[orientation];
  const headerMm = qr ? PRINT_QR_MM + 2 : 15;
  const footerMm = 8;
  const stripMm = strip ? PRINT_STRIP_MM : 0;
  const bodyMm = page.height - headerMm - footerMm - stripMm;
  const rows = count + 1;
  const base = { headerMm, footerMm, bodyMm, stripMm, headRowMm: HEAD_ROW, fontPt: 9 };
  if (orientation === "landscape") {
    // 지도는 왼쪽 정사각형(범례는 지도 아래 한 줄), 표는 오른쪽
    const legendMm = 6;
    const side = bodyMm - legendMm;
    const gapMm = 4;
    const rowMm = floor1(Math.min(MAX_ROW, (bodyMm - HEAD_ROW) / rows));
    return { ...base, map: { width: side, height: side }, gapMm, legendMm, tableWidthMm: page.width - side - gapMm, rowMm };
  }
  // 지도는 위, 표는 아래. 필지가 많으면 줄을 낮추고 지도 칸을 줄인다. 고도 띠까지 있으면 조금 더 낮춘다(지도 70mm를 지키게)
  const legendMm = 6;
  const gapMm = 3;
  const rowMm = rows > 20 ? (strip ? 4.6 : 5) : 6.5;
  const mapHeight = floor1(Math.min(MAX_PORTRAIT_MAP, bodyMm - gapMm - legendMm - HEAD_ROW - rows * rowMm));
  return { ...base, map: { width: page.width, height: mapHeight }, gapMm, legendMm, tableWidthMm: page.width, rowMm };
}

/** 글자 폭의 어림: 한글 · 한자는 1, 그 밖(숫자 · 공백 · 기호)은 0.55 */
export function textUnits(text: string): number {
  return [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 || ch === "…" ? 1 : 0.55), 0);
}

/** 순서표 주소 칸의 '도보' 표시: 도로 끝(P)에서 필지까지의 직선거리와, 10m 이상 걸어 오르면 높이 (DESIGN 3.3). 인쇄 지도의 P에는 글을 적지 않는다 */
export function walkTag(meters: number | undefined, rise: number | null | undefined): string {
  if (meters === undefined) return "도보"; // 거리를 모르면 오르막도 적지 않는다
  return [`도보 ${meters}m`, rise && rise >= CLIMB_MIN_M ? `▲${rise}m` : ""].filter(Boolean).join(" ");
}

/** 모든 주소에 같은 앞부분 중 시 · 도 · 구 · 군까지(첫 마디는 "부산"처럼 줄여 써도 된다). 읍 · 면 · 동 · 리와 번지는 표에 남긴다. 하나뿐이면 없다 */
export function commonPrefix(addresses: readonly string[]): string {
  if (addresses.length < 2) return "";
  const words = addresses.map((a) => a.trim().split(/\s+/));
  const limit = Math.min(...words.map((w) => w.length - 2));
  let n = 0;
  while (n < limit && (n === 0 || /[시도구군]$/.test(words[0][n])) && words.every((w) => w[n] === words[0][n])) n++;
  return words[0].slice(0, n).join(" ");
}

/** 한 칸(글자 폭 max)에 넘치면 앞쪽을 줄여 끝(동 · 번지)이 남게 한다 */
export function fitAddress(address: string, max: number): string {
  if (textUnits(address) <= max) return address;
  const chars = [...address];
  while (chars.length > 1 && textUnits(`…${chars.join("")}`) > max) chars.shift();
  return `…${chars.join("").trimStart()}`;
}

/** 축척 막대: maxPx 안에 들어가는 가장 긴 1 · 2 · 5 단위의 거리 */
export function scaleBar(metersPerPixel: number, maxPx = 120): { px: number; label: string } {
  const max = metersPerPixel * maxPx;
  const unit = 10 ** Math.floor(Math.log10(max));
  const meters = [5, 2, 1].map((k) => k * unit).find((v) => v <= max) ?? unit;
  return { px: Math.round(meters / metersPerPixel), label: meters >= 1000 ? `${meters / 1000}km` : `${meters}m` };
}
