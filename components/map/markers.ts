// 지도 마커 그림: 그림 파일 없이 SVG로 직접 만든다. scale은 지도 확대 단계에 맞춘 크기 비율이다(lib/core/mapDrawing의 mapScale).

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

/** 방문 순번 마커: 순번만이면 물방울, 일차-순번(1-3)이면 가로로 긴 알약 모양 */
export function orderMarker(text: string, color: string, scale: number): MarkerArt {
  const label = (x: number, y: number, size: number) => `<text x='${x}' y='${y}' font-size='${size}' font-weight='700' text-anchor='middle' fill='white' font-family='Arial, sans-serif'>${text}</text>`;
  if (!text.includes("-")) return art(32, 40, 16, 40, scale, drop(color) + label(16, text.length > 1 ? 21 : 22, text.length > 1 ? 13 : 15));
  const width = text.length > 3 ? 50 : 42;
  const mid = width / 2;
  return art(width, 33, mid, 33, scale, `<path d='M${mid - 5} 22l5 10 5-10z' fill='${color}'/><rect x='1' y='1' width='${width - 2}' height='23' rx='11.5' fill='${color}' stroke='white' stroke-width='1.5'/>` + label(mid, 17, 13));
}

/** 출발지(도착지) 마커: 검은 네모 */
export function originMarker(scale: number): MarkerArt {
  return art(28, 28, 14, 14, scale, `<rect x='2' y='2' width='24' height='24' rx='6' fill='#111827' stroke='white' stroke-width='2.5'/><rect x='9' y='9' width='10' height='10' rx='1' fill='white'/>`);
}

/** 가는 방향 화살표(흰 꺾쇠): 지도 위에 겹쳐 놓는 HTML. angle은 동쪽 0도, 시계 방향. 선 색의 어두운 테두리로 밝은 곳에서도 보이게 한다 */
export function arrowElement(size: number, angle: number, color: string): HTMLElement {
  const el = document.createElement("div");
  el.dataset.testid = "route-arrow";
  el.style.cssText = `width:${size}px;height:${size}px;transform:rotate(${angle}deg);pointer-events:none`;
  el.innerHTML = `<svg width='${size}' height='${size}' viewBox='0 0 12 12' fill='none' stroke-linecap='round' stroke-linejoin='round'><path d='M4 2.5L8.5 6 4 9.5' stroke='${color}' stroke-width='4'/><path d='M4 2.5L8.5 6 4 9.5' stroke='white' stroke-width='2'/></svg>`;
  return el;
}
