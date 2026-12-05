// Design Ref: §8.7 지도 그리기 — 지도에서 번호 라벨을 끌어 교환할 때의 판정 (순수 계산, 화면 px).
// 움직임의 값(시간 · 거리)은 여기에 모아 둔다. 동료의 피드백에 따라 조금씩 고친다.

export const DRAG = {
  /** 마우스: 누른 채 이만큼 움직이면 끌기 (px) */
  startPx: 4,
  /** 손가락: 이만큼 꾹 누르면 라벨을 집는다 (ms) */
  holdMs: 400,
  /** 손가락: 집기 전에 이보다 많이 움직이면 지도 움직이기로 본다 (px) */
  holdSlopPx: 10,
  /** 끌던 라벨이 다른 라벨 · 점에 이만큼 가까우면 받는다 (px) */
  reachPx: 36,
  /** 손가락에 가리지 않게 집은 라벨을 띄우는 높이 (px) */
  touchLiftPx: 44,
  /** 놓을 곳이 없을 때 제자리로 돌아가는 시간, 교환할 때 숫자가 뒤집히는 시간 (ms) */
  returnMs: 220,
  flipMs: 360,
} as const;

type Point = { x: number; y: number };

/** 지도에 놓인 번호 라벨 하나의 자리 */
export type LabelHit = {
  id: string;
  /** 라벨의 가운데 */
  center: Point;
  /** 필지의 실제 위치(점) */
  point: Point;
  width: number;
  height: number;
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** 점을 눌렀다고 볼 거리, 손가락으로 라벨을 누를 때의 최소 크기 (px) */
const DOT_PX = 10;
const FINGER_PX = 44;

/** 누른 자리의 라벨: 라벨 상자 안(뒤에 그린 것이 위), 없으면 가까운 점. 손가락은 넉넉하게 본다 */
export function labelUnder<T extends LabelHit>(at: Point, hits: readonly T[], finger: boolean): T | null {
  const inside = (h: T) => {
    const [w, ht] = finger ? [Math.max(h.width, FINGER_PX), Math.max(h.height, FINGER_PX)] : [h.width, h.height];
    return Math.abs(at.x - h.center.x) <= w / 2 && Math.abs(at.y - h.center.y) <= ht / 2;
  };
  const onLabel = [...hits].reverse().find(inside);
  if (onLabel) return onLabel;
  return hits.find((h) => distance(at, h.point) <= (finger ? FINGER_PX / 2 : DOT_PX)) ?? null;
}

/** 끌던 라벨(가운데가 at)을 놓으면 받을 필지: 라벨이나 점이 가장 가까운 것. 자기 자신과 먼 것은 받지 않는다 */
export function dropTarget(at: Point, hits: readonly LabelHit[], draggedId: string): string | null {
  let best: string | null = null;
  let nearest: number = DRAG.reachPx;
  for (const h of hits) {
    if (h.id === draggedId) continue;
    const d = Math.min(distance(at, h.center), distance(at, h.point));
    if (d <= nearest) [best, nearest] = [h.id, d];
  }
  return best;
}
