// 지도 마커 그림: 그림 파일 없이 SVG로 직접 만든다. scale은 지도 확대 단계에 맞춘 크기 비율이다(lib/core/mapDrawing의 mapScale).

import { ELEVATION_TAG_HEIGHT, elevationTagWidth, labelSize } from "@/lib/core/mapLabels";

export type MarkerArt = {
  src: string;
  width: number;
  height: number;
  /** 그림에서 지도 위치에 맞출 점 */
  anchorX: number;
  anchorY: number;
};

function art(width: number, height: number, anchorX: number, anchorY: number, scale: number, body: string): MarkerArt {
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${width} ${height}'>${body}</svg>`;
  return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width: w, height: h, anchorX: Math.round(anchorX * scale), anchorY: Math.round(anchorY * scale) };
}

const drop = (color: string) => `<path d='M16 1C7.7 1 1 7.7 1 16c0 10.5 15 23 15 23s15-12.5 15-23C31 7.7 24.3 1 16 1z' fill='${color}' stroke='white' stroke-width='1.5'/>`;

/** 필지 마커: 선택 안 됨(파랑) / 선택됨(초록 + 체크) */
export function parcelPin(color: string, checked: boolean, scale: number): MarkerArt {
  const mark = checked
    ? `<circle cx='16' cy='16' r='9' fill='white'/><path d='M11 16l3.5 3.5L21 12.5' stroke='${color}' stroke-width='2.6' fill='none' stroke-linecap='round' stroke-linejoin='round'/>`
    : `<circle cx='16' cy='16' r='5' fill='white'/>`;
  return art(32, 40, 16, 40, scale, drop(color) + mark);
}

/** 진하게 그릴 때 라벨 둘레에 두르는 테의 여백 (px, 비율 1) */
const FOCUS_PAD = 5;

/** 방문 순번 라벨: 둥근 말풍선의 글 부분. 실제 위치까지 잇는 선과 점은 따로 그린다(라벨이 겹치면 라벨만 옮기기 때문). 해발을 알면 아래에 작은 칸을 붙인다. 크기는 labelSize와 같다.
 * focus(고도 그래프와 함께 고른 번호)면 검은 테를 두르고 해발 칸을 검게 칠한다. 테 만큼 그림만 커지고 가운데는 그대로다 */
export function orderLabel(text: string, color: string, scale: number, elevation?: number, focus = false): MarkerArt {
  const { width, height } = labelSize(text, 1, elevation);
  const pill = labelSize(text, 1);
  const size = text.includes("-") || text.length > 1 ? 13 : 14;
  const pad = focus ? FOCUS_PAD : 0;
  let body = "";
  if (focus) {
    body += `<rect x='${(width - pill.width) / 2 - 2.5}' y='-2.5' width='${pill.width + 5}' height='${pill.height + 5}' rx='${(pill.height + 5) / 2}' fill='white' stroke='#111827' stroke-width='3.5'/>`;
  }
  body +=
    `<rect x='${(width - pill.width) / 2 + 1}' y='1' width='${pill.width - 2}' height='${pill.height - 2}' rx='${(pill.height - 2) / 2}' fill='${color}' stroke='white' stroke-width='1.5'/>` +
    `<text x='${width / 2}' y='${pill.height / 2 + size * 0.36}' font-size='${size}' font-weight='700' text-anchor='middle' fill='white' font-family='Arial, sans-serif'>${text}</text>`;
  if (elevation !== undefined) {
    const tag = elevationTagWidth(elevation);
    body +=
      `<rect x='${(width - tag) / 2 + 0.5}' y='${pill.height}' width='${tag - 1}' height='${ELEVATION_TAG_HEIGHT - 1}' rx='4' fill='${focus ? "#111827" : "white"}' stroke='${focus ? "#111827" : color}' stroke-width='1'/>` +
      `<text x='${width / 2}' y='${pill.height + 10.5}' font-size='10.5' font-weight='700' text-anchor='middle' fill='${focus ? "white" : "#111827"}' font-family='Arial, sans-serif'>${elevation}m</text>`;
  }
  if (!pad) return art(width, height, width / 2, height / 2, scale, body);
  return art(width + pad * 2, height + pad * 2, width / 2 + pad, height / 2 + pad, scale, `<g transform='translate(${pad} ${pad})'>${body}</g>`);
}

/** 라벨이 가리키는 실제 위치의 점 */
export function anchorDot(color: string, scale: number): MarkerArt {
  return art(12, 12, 6, 6, scale, `<circle cx='6' cy='6' r='4.5' fill='${color}' stroke='white' stroke-width='2'/>`);
}

/** 출발지(도착지) 마커: 검은 네모 */
export function originMarker(scale: number): MarkerArt {
  return art(28, 28, 14, 14, scale, `<rect x='2' y='2' width='24' height='24' rx='6' fill='#111827' stroke='white' stroke-width='2.5'/><rect x='9' y='9' width='10' height='10' rx='1' fill='white'/>`);
}

/** 가는 방향 화살표(흰 꺾쇠): 지도 위에 겹쳐 놓는 HTML. angle은 동쪽 0도, 시계 방향. 선 색의 어두운 테두리로 밝은 곳에서도 보이게 한다.
 * 걸어서 오르는 선(climb)은 겹 꺾쇠로 그려 평지와 가른다 */
export function arrowElement(size: number, angle: number, color: string, climb = false): HTMLElement {
  const el = document.createElement("div");
  el.dataset.testid = "route-arrow";
  el.style.cssText = `width:${size}px;height:${size}px;transform:rotate(${angle}deg);pointer-events:none`;
  if (climb) el.dataset.climb = "";
  const d = climb ? "M2 2.5L6 6 2 9.5M6.5 2.5L10.5 6 6.5 9.5" : "M4 2.5L8.5 6 4 9.5";
  el.innerHTML = `<svg width='${size}' height='${size}' viewBox='0 0 12 12' fill='none' stroke-linecap='round' stroke-linejoin='round'><path d='${d}' stroke='${color}' stroke-width='4'/><path d='${d}' stroke='white' stroke-width='2'/></svg>`;
  return el;
}

/** 인쇄 지도의 '출발지' 표시의 크기 (px) */
export const ORIGIN_SIGN = { width: 78, height: 22 };

/** 첫 구간이 큰 지도를 나가는 자리의 표시 "← ■ 출발지". ■는 범례 · 작은 지도의 출발지 모양, angle은 출발지 방향 (동쪽 0도, 시계 방향) */
export function originSignElement(angle: number, ratio = 1): HTMLElement {
  const el = document.createElement("div");
  el.dataset.testid = "print-origin-sign";
  // 인쇄 지도는 ratio배로 그려 줄이므로 크기를 모두 그만큼 키운다
  const px = (v: number) => `${v * ratio}px`;
  el.style.cssText = `display:flex;align-items:center;justify-content:center;gap:${px(4)};box-sizing:border-box;width:${px(ORIGIN_SIGN.width)};height:${px(ORIGIN_SIGN.height)};border:${px(1.5)} solid #000;border-radius:${px(4)};background:#fff;color:#000;font:700 ${px(11)} sans-serif;white-space:nowrap;pointer-events:none`;
  const size = (v: number) => v * ratio;
  el.innerHTML = `<svg width='${size(12)}' height='${size(12)}' viewBox='0 0 12 12' style='transform:rotate(${angle}deg)' fill='none' stroke='#000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M1 6h9M6.5 2.5L10 6 6.5 9.5'/></svg><svg width='${size(8)}' height='${size(8)}' viewBox='0 0 8 8'><rect width='8' height='8' fill='#000'/></svg><span>출발지</span>`;
  return el;
}

/** 차 세우는 곳 표시의 크기 (px): 경로보다 눈에 띄지 않게 P는 지시선 끝의 점만 하게, 글은 읽히는 가장 작은 크기로 (DESIGN 3.3). tagWidth는 글의 폭(오르막을 함께 적으면 riseWidth) */
export const PARKING = { box: 12, gap: 1, tag: 10, tagWidth: 62, riseWidth: 94 };

/** 차 세우는 곳: 'P' 네모와 그 아래의 걷는 거리(10m 이상 오르면 높이도). P의 가운데가 도로 끝에 오게 놓는다 */
export function parkingElement(meters: number | undefined, rise?: number): HTMLElement {
  const root = document.createElement("div");
  root.dataset.testid = "parking";
  root.style.cssText = `display:flex;flex-direction:column;align-items:center;gap:${PARKING.gap}px;height:${PARKING.box + PARKING.gap + PARKING.tag}px;pointer-events:none`;
  const box = document.createElement("span");
  box.textContent = "P";
  box.style.cssText = `width:${PARKING.box}px;height:${PARKING.box}px;box-sizing:border-box;border:1px solid #111827;border-radius:3px;background:#fff;color:#111827;font:700 9px/${PARKING.box - 2}px sans-serif;text-align:center`;
  const tag = document.createElement("span");
  tag.textContent = `${meters === undefined ? "걸어서" : `걸어서 약 ${meters}m`}${rise === undefined ? "" : ` · ▲${rise}m`}`;
  tag.style.cssText = `color:#111827;font:600 8px/${PARKING.tag}px sans-serif;white-space:nowrap;text-shadow:0 0 2px #fff,0 0 2px #fff,0 0 2px #fff,0 0 2px #fff`;
  root.append(box, tag);
  return root;
}

/** 인쇄 지도의 차 세우는 곳 'P' 한 변 (종이 px). 걷는 거리 · 높이는 순서표에 적는다 (DESIGN 3.3) */
export const PRINT_PARKING_PX = 14;

/** 인쇄 지도의 작은 'P'. ratio는 지도를 줄이는 비율 */
export function printParkingElement(ratio = 1): HTMLElement {
  const el = document.createElement("div");
  el.dataset.testid = "parking";
  const px = (v: number) => `${v * ratio}px`;
  el.style.cssText = `width:${px(PRINT_PARKING_PX)};height:${px(PRINT_PARKING_PX)};box-sizing:border-box;border:${px(1.5)} solid #111827;border-radius:${px(3.5)};background:#fff;color:#111827;font:700 ${px(9)}/${px(11)} sans-serif;text-align:center;pointer-events:none`;
  el.textContent = "P";
  return el;
}

/** 오르막 칩의 크기 (번호 라벨이 덮지 않게 비워 둘 때 쓴다) */
export const CLIMB_CHIP = { width: 52, height: 20 };

/** 걸어서 오르는 구간의 "▲60m" 칩 */
export function climbElement(rise: number, color: string): HTMLElement {
  const el = document.createElement("div");
  el.dataset.testid = "climb-chip";
  el.textContent = `▲${rise}m`;
  el.style.cssText = `border:2px solid ${color};border-radius:10px;background:#fff;color:#111827;padding:0 5px;font:700 11px/16px sans-serif;white-space:nowrap;pointer-events:none`;
  return el;
}
