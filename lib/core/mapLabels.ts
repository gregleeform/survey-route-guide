// Design Ref: §8.7 지도 그리기 — 번호 라벨의 자리. 라벨이 겹치면 크기는 두고 자리만 옮기며, 실제 위치까지는 선을 늘여 잇는다.
// 지도 SDK를 모르는 순수 계산이다. 화면 좌표(px, 아래로 갈수록 y가 커짐)로 자리를 정한다.
// 위경도를 화면 좌표로 바꾸는 일은 지도 쪽에서 한다: 지도마다 투영이 달라(카카오 지도는 위경도에 대해 조금 기울어 있다) 여기서 어림하면 가장자리가 어긋난다.

/** 겹치지 않을 때 라벨 아래의 짧은 꼬리 길이(px) */
export const LABEL_TAIL_PX = 10;
/** 라벨을 보내 보는 거리(px): 가까운 자리부터 */
const DISTANCES = [LABEL_TAIL_PX, 24, 40, 58, 78, 100, 124, 150];
/** 라벨을 보내 보는 방향(도, 화면 기준 시계 방향): 바로 위부터, 위쪽, 옆, 아래 */
const ANGLES = [-90, -60, -120, -30, -150, 0, 180, 30, 150, 60, 120, 90];
/** 라벨 사이에 두는 틈(px) */
const GAP = 2;
/** 다른 필지의 실제 위치(점)로 비워 두는 크기(px) */
const DOT = 8;

export type Rect = { left: number; top: number; right: number; bottom: number };
/** 라벨 하나: x, y는 가리키는 실제 위치 */
export type LabelBox = { id: string; x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };

/** 번호 아래에 붙는 해발 칸의 높이와 너비 (px, 비율 1) */
export const ELEVATION_TAG_HEIGHT = 15;
export const elevationTagWidth = (elevation: number) => 10 + 7 * `${elevation}m`.length;

/** 번호 라벨의 크기. text는 "3" 또는 "1-3", scale은 확대 단계에 맞춘 비율, elevation을 주면 해발 칸까지 */
export function labelSize(text: string, scale: number, elevation?: number): { width: number; height: number } {
  let [width, height] = text.includes("-") ? [text.length > 3 ? 46 : 38, 22] : [text.length > 1 ? 28 : 24, 24];
  if (elevation !== undefined) {
    width = Math.max(width, elevationTagWidth(elevation));
    height += ELEVATION_TAG_HEIGHT;
  }
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

const rectAt = (center: Point, width: number, height: number, pad = 0): Rect => ({
  left: center.x - width / 2 - pad,
  top: center.y - height / 2 - pad,
  right: center.x + width / 2 + pad,
  bottom: center.y + height / 2 + pad,
});
const overlapArea = (a: Rect, b: Rect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const contains = (r: Rect, p: Point) => p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom;
const within = (inner: Rect, outer: Rect) => inner.left >= outer.left && inner.top >= outer.top && inner.right <= outer.right && inner.bottom <= outer.bottom;
/** 선분 위의 점들 (겹침을 어림으로 살필 때 쓴다) */
const along = (a: Point, b: Point): Point[] => Array.from({ length: 9 }, (_, i) => ({ x: a.x + ((b.x - a.x) * (i + 1)) / 10, y: a.y + ((b.y - a.y) * (i + 1)) / 10 }));

/**
 * 라벨마다 가운데 자리를 정한다. 혼자면 실제 위치 바로 위, 겹치면 가까운 빈 자리로 옮긴다.
 * fixed는 비워 둘 자리(출발지 마커 등), view는 보이는 지도 범위다(그 안의 필지는 라벨도 안에 둔다).
 * 자리가 모자라면 겹치는 넓이가 가장 작은 곳에 둔다. blocked(인쇄의 작은 지도)는 자리가 모자라도 덮지 않는다.
 */
export function spreadLabels(labels: readonly LabelBox[], options: { fixed?: readonly Rect[]; view?: Rect; blocked?: readonly Rect[] } = {}): Map<string, Point> {
  const { fixed = [], view, blocked = [] } = options;
  // 몰려 있는 것부터 자리를 잡는다. 들어온 순서와 무관하게 같은 결과가 나오게 좌표와 id로만 정렬한다
  const crowd = new Map(labels.map((l) => [l.id, labels.filter((o) => Math.hypot(o.x - l.x, o.y - l.y) < 60).length]));
  const ordered = [...labels].sort((a, b) => crowd.get(b.id)! - crowd.get(a.id)! || a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));

  const placed: Rect[] = [...fixed, ...blocked];
  const leaders: Point[] = [];
  const out = new Map<string, Point>();
  for (const label of ordered) {
    const anchor = { x: label.x, y: label.y };
    const dots = labels.filter((o) => o.id !== label.id).map((o) => rectAt(o, DOT, DOT));
    const candidates = DISTANCES.flatMap((distance) =>
      ANGLES.map((angle) => {
        const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
        const center = {
          x: Math.round((anchor.x + cos * (distance + (label.width / 2) * Math.abs(cos))) * 100) / 100,
          y: Math.round((anchor.y + sin * (distance + (label.height / 2) * Math.abs(sin))) * 100) / 100,
        };
        return { center, box: rectAt(center, label.width, label.height) };
      }),
    );
    // 점이 조금이라도 보이면(가장자리에 반쯤 걸쳐도) 라벨은 지도 안에 둔다
    const visible = view && contains({ left: view.left - DOT / 2, top: view.top - DOT / 2, right: view.right + DOT / 2, bottom: view.bottom + DOT / 2 }, anchor);
    const inView = visible ? candidates.filter((c) => within(c.box, view)) : candidates;
    const open = (inView.length > 0 ? inView : candidates).filter((c) => blocked.every((r) => overlapArea(c.box, r) === 0));
    const usable = open.length > 0 ? open : candidates;
    const free = (c: (typeof candidates)[number]) => placed.every((r) => overlapArea(rectAt(c.center, label.width, label.height, GAP), r) === 0);
    const covered = (box: Rect) => placed.reduce((sum, r) => sum + overlapArea(box, r), 0);
    // 좋은 자리부터: ① 다른 라벨 · 점을 덮지 않고 선도 엇갈리지 않음 ② 라벨끼리만 겹치지 않음 ③ 가장 덜 겹침
    const chosen =
      usable.find(
        (c) =>
          free(c) &&
          dots.every((d) => overlapArea(c.box, d) === 0) &&
          !leaders.some((p) => contains(c.box, p)) &&
          !along(anchor, c.center).some((p) => placed.some((r) => contains(r, p))),
      ) ??
      usable.find(free) ??
      usable.reduce((best, c) => (covered(c.box) < covered(best.box) ? c : best));
    placed.push(chosen.box);
    leaders.push(...along(anchor, chosen.center));
    out.set(label.id, chosen.center);
  }
  return out;
}
