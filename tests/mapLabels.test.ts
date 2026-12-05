// 플랜 04: 번호 라벨이 겹치면 라벨은 크기를 두고 자리만 옮기고, 실제 위치까지 선을 늘인다 (지도 SDK와 무관한 순수 계산)

import { describe, expect, it } from "vitest";
import { LABEL_TAIL_PX, labelSize, layoutLabels, spreadLabels, type LabelBox } from "@/lib/core/mapLabels";
import { offsetCoord } from "@/lib/core/roadEnd";

type Rect = { left: number; top: number; right: number; bottom: number };
const rectOf = (c: { x: number; y: number }, w: number, h: number): Rect => ({ left: c.x - w / 2, top: c.y - h / 2, right: c.x + w / 2, bottom: c.y + h / 2 });
const overlap = (a: Rect, b: Rect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
const label = (id: string, x: number, y: number, width = 38, height = 22): LabelBox => ({ id, x, y, width, height });
const rects = (labels: LabelBox[], at: Map<string, { x: number; y: number }>) => labels.map((l) => rectOf(at.get(l.id)!, l.width, l.height));
const countOverlaps = (list: Rect[]) => list.reduce((n, a, i) => n + list.slice(i + 1).filter((b) => overlap(a, b)).length, 0);

/** 휴대폰의 작은 지도처럼 좁은 곳(150×150px)에 22곳. 실행할 때마다 같다 */
const cluster = Array.from({ length: 22 }, (_, i) => label(`p${i}`, 200 + ((i * 67) % 150), 200 + ((i * 41 + (i % 5) * 29) % 150)));

describe("labelSize — 라벨 크기", () => {
  it("글이 길수록 넓고, 지도 확대 비율을 따른다", () => {
    expect(labelSize("1-3", 1).width).toBeGreaterThan(labelSize("3", 1).width);
    expect(labelSize("2-12", 1).width).toBeGreaterThan(labelSize("1-3", 1).width);
    expect(labelSize("1-3", 0.8).width).toBeLessThan(labelSize("1-3", 1).width);
  });
});

describe("spreadLabels — 겹치지 않는 라벨 자리", () => {
  it("혼자면 실제 위치 바로 위에 짧은 꼬리를 두고 놓는다", () => {
    const l = label("a", 100, 100);
    expect(spreadLabels([l]).get("a")).toEqual({ x: 100, y: 100 - LABEL_TAIL_PX - l.height / 2 });
  });

  it("같은 곳의 두 라벨은 겹치지 않게 벌린다", () => {
    const two = [label("a", 100, 100), label("b", 100, 100)];
    expect(countOverlaps(rects(two, spreadLabels(two)))).toBe(0);
  });

  it("좁은 곳에 22개가 몰려도 서로 겹치지 않고, 너무 멀리 보내지 않는다", () => {
    const at = spreadLabels(cluster);
    expect(at.size).toBe(22);
    expect(countOverlaps(rects(cluster, at))).toBe(0);
    for (const l of cluster) expect(Math.hypot(at.get(l.id)!.x - l.x, at.get(l.id)!.y - l.y)).toBeLessThan(200);
  });

  it("라벨이 다른 필지의 실제 위치(점)를 덮지 않는다", () => {
    const some = cluster.slice(0, 10);
    const placed = rects(some, spreadLabels(some));
    some.forEach((l, i) => {
      placed.forEach((r, j) => {
        if (i !== j) expect(l.x > r.left && l.x < r.right && l.y > r.top && l.y < r.bottom).toBe(false);
      });
    });
  });

  it("비워 둘 자리(출발지 마커)를 피한다", () => {
    const origin: Rect = { left: 80, top: 55, right: 120, bottom: 95 }; // 기본 자리(위쪽)를 막는다
    const l = label("a", 100, 100);
    expect(overlap(rectOf(spreadLabels([l], { fixed: [origin] }).get("a")!, l.width, l.height), origin)).toBe(false);
  });

  it("보이는 지도 안의 필지는 라벨도 지도 안에 둔다", () => {
    const view: Rect = { left: 0, top: 0, right: 390, bottom: 422 };
    const edge = [label("top", 200, 6), label("left", 4, 200), label("corner", 386, 418)];
    const at = spreadLabels(edge, { view });
    for (const r of rects(edge, at)) {
      expect(r.left).toBeGreaterThanOrEqual(0);
      expect(r.top).toBeGreaterThanOrEqual(0);
      expect(r.right).toBeLessThanOrEqual(390);
      expect(r.bottom).toBeLessThanOrEqual(422);
    }
  });

  it("목록의 순서가 달라도 같은 자리를 돌려준다", () => {
    const forward = spreadLabels(cluster);
    const backward = spreadLabels([...cluster].reverse());
    for (const l of cluster) expect(backward.get(l.id)).toEqual(forward.get(l.id));
  });

  it("자리가 모자라도 모든 라벨에 자리를 준다", () => {
    const pile = Array.from({ length: 80 }, (_, i) => label(`x${i}`, 100, 100));
    expect(spreadLabels(pile).size).toBe(80);
  });
});

describe("layoutLabels — 위경도로 라벨 자리 정하기", () => {
  const point = { lat: 35.18, lng: 129.07 };

  it("혼자면 라벨은 실제 위치의 북쪽(화면 위)에 놓인다", () => {
    const [l] = layoutLabels([{ id: "a", point, text: "1" }], { metersPerPixel: 4, scale: 1 });
    expect(l.point).toEqual(point);
    expect(l.at.lat).toBeGreaterThan(point.lat);
    expect(l.at.lng).toBeCloseTo(point.lng, 6);
  });

  it("가까운 두 지점은 라벨이 겹치지 않게 벌리고, 확대하면(1px당 미터가 작으면) 둘 다 제자리 위에 놓는다", () => {
    const items = [{ id: "a", point, text: "1-1" }, { id: "b", point: offsetCoord(point, 60, 90), text: "1-2" }];
    const moved = (mpp: number) => layoutLabels(items, { metersPerPixel: mpp, scale: 1 }).filter((l) => Math.abs(l.at.lng - l.point.lng) > 1e-6).length;
    expect(moved(8)).toBeGreaterThan(0); // 화면에서 7.5px 떨어짐
    expect(moved(0.5)).toBe(0); // 120px 떨어짐
  });
});
