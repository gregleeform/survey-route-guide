// 플랜 20: 인쇄 지도의 필지 확대 + 작은 전체 지도 (지도 SDK와 무관한 순수 계산)

import { describe, expect, it } from "vitest";
import { spreadLabels, type Rect } from "@/lib/core/mapLabels";
import { daysDrawing } from "@/lib/core/mapDrawing";
import { KEYMAP_AREA_MM2, KEYMAP_LONG_MM, KEYMAP_SHORT_MM, originSign, PAPER_PADDING, printKeymap, tagSpot } from "@/lib/core/printKeymap";
import { offsetCoord } from "@/lib/core/roadEnd";
import { planRoute } from "@/lib/core/route";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";

const PX_PER_MM = 96 / 25.4;
const HOME: Coord = { lat: 35.2, lng: 129.1 };
/** HOME에서 동쪽 e(m), 북쪽 n(m) */
const at = (e: number, n: number) => offsetCoord(offsetCoord(HOME, e, 90), n, 0);
/** 500m 안에 모인 필지 n곳 */
const cluster = (n: number) => Array.from({ length: n }, (_, i) => at((i % 6) * 90, Math.floor(i / 6) * 90));
const MAP = { width: 155, height: 154 };

describe("printKeymap — 작은 지도를 넣을지", () => {
  it("출발지가 가까우면 넣지 않는다", () => {
    const near = cluster(5);
    expect(printKeymap([...near, at(-200, -200)], near, MAP)).toBeNull();
  });

  it("출발지가 멀면 1곳이든 30곳이든 넣는다", () => {
    for (const n of [1, 30]) {
      const near = cluster(n);
      expect(printKeymap([...near, at(-20000, -5000)], near, MAP)).not.toBeNull();
    }
  });

  it("큰 지도에 맞출 점으로 판정한다: 필지가 모여 있어도 P가 멀면 넣지 않는다", () => {
    const parcels = cluster(5);
    const all = [...parcels, at(-6000, 0)];
    expect(printKeymap(all, parcels, MAP)).not.toBeNull();
    expect(printKeymap(all, [...parcels, at(-3000, 0)], MAP)).toBeNull();
  });

  it("맞춘 두 모서리는 필지를 모두 담고, 한 곳뿐이어도 지나치게 확대하지 않게 넓이가 있다", () => {
    const one = [at(0, 0)];
    const [sw, ne] = printKeymap([...one, at(-20000, 0)], one, MAP)!.fit;
    expect(sw.lat).toBeLessThan(one[0].lat);
    expect(ne.lat).toBeGreaterThan(one[0].lat);
    expect(sw.lng).toBeLessThan(one[0].lng);
    expect(ne.lng).toBeGreaterThan(one[0].lng);
    expect((ne.lat - sw.lat) * 111_320).toBeGreaterThan(300);
    expect((ne.lat - sw.lat) * 111_320).toBeLessThan(600);
  });
});

describe("printKeymap — 작은 지도의 모양", () => {
  const near = cluster(5);
  const shape = (e: number, n: number) => printKeymap([...near, at(e, n)], near, MAP)!.size;

  it("동서로 긴 경로는 가로형, 남북으로 긴 경로는 세로형, 비슷하면 정사각", () => {
    const wide = shape(-20000, 0);
    const tall = shape(0, -20000);
    const square = shape(-20000, -20000);
    expect(wide.width).toBeGreaterThan(wide.height * 1.5);
    expect(tall.height).toBeGreaterThan(tall.width * 1.5);
    expect(Math.abs(square.width - square.height)).toBeLessThan(4);
    expect(square.width * square.height).toBeCloseTo(KEYMAP_AREA_MM2, -2);
  });

  it("아주 긴 경로도 긴 쪽 · 짧은 쪽 한계를 넘지 않는다", () => {
    for (const size of [shape(-200000, 0), shape(0, -200000)]) {
      expect(Math.max(size.width, size.height)).toBe(KEYMAP_LONG_MM);
      expect(Math.min(size.width, size.height)).toBe(KEYMAP_SHORT_MM);
    }
  });

  it("상자는 그림 위의 제목 한 줄까지다", () => {
    const narrow = printKeymap([...near, at(0, -200000)], near, MAP)!;
    const wide = printKeymap([...near, at(-200000, 0)], near, MAP)!;
    expect(narrow.box.height - narrow.size.height).toBe(wide.box.height - wide.size.height);
    expect(narrow.box.height).toBeGreaterThan(narrow.size.height);
    expect(narrow.box.width).toBe(narrow.size.width);
  });
});

describe("printKeymap — 여백: 가릴 것이 없으면 가운데, 있으면 한 쪽을 비운다", () => {
  const far = at(-20000, -20000);
  /** 지도 칸을 꽉 채우는 네 모서리(1px = mpp m): 왼쪽 위에도 필지가 있다 */
  const fill = (map: { width: number; height: number }, mpp = 4) => {
    const [w, h] = [(map.width * PX_PER_MM - 80) * mpp * 0.95, (map.height * PX_PER_MM - 96) * mpp * 0.95];
    return [at(0, 0), at(w, 0), at(0, h), at(w, h)];
  };
  const maps = [MAP, { width: 194, height: 70 }, { width: 194, height: 150 }];

  it("작은 지도 밑에 들어가는 점 · 길이 없으면 여백을 더 두지 않는다", () => {
    const diagonal = [at(0, 0), at(950, 950)];
    const k = printKeymap([...diagonal, far], diagonal, MAP)!;
    expect(k.side).toBe("none");
    expect(k.padding).toEqual(PAPER_PADDING);
  });

  it("점이 없어도 필지 사이의 길이 작은 지도 밑을 지나면 비운다", () => {
    const diagonal = [at(0, 0), at(950, 950)];
    expect(printKeymap([...diagonal, far], diagonal, MAP)!.side).toBe("none");
    const k = printKeymap([...diagonal, far], diagonal, MAP, [[at(0, 0), at(0, 950), at(950, 950)]])!;
    expect(k.side).not.toBe("none");
  });

  it("비울 때는 위나 왼쪽 가운데 한 쪽만, 맞춘 점이 모두 작은 지도 밖이 되게", () => {
    for (const map of maps) {
      const corners = fill(map);
      const k = printKeymap([...corners, far], corners, map)!;
      const right = (k.box.left + k.box.width) * PX_PER_MM;
      const bottom = (k.box.top + k.box.height) * PX_PER_MM;
      if (k.side === "top") {
        expect(k.padding.top).toBeGreaterThanOrEqual(bottom);
        expect(k.padding.left).toBe(PAPER_PADDING.left);
      } else {
        expect(k.side).toBe("left");
        expect(k.padding.left).toBeGreaterThanOrEqual(right);
        expect(k.padding.top).toBe(PAPER_PADDING.top);
      }
    }
  });

  it("큰 지도가 덜 작아지는 쪽을 비운다: 낮고 넓은 칸에서는 왼쪽, 좁고 높은 칸에서는 위", () => {
    for (const [map, side] of [[{ width: 194, height: 80 }, "left"], [{ width: 80, height: 194 }, "top"]] as const) {
      const corners = fill(map);
      expect(printKeymap([...corners, far], corners, map)!.side).toBe(side);
    }
  });
});

describe("originSign — '출발지' 표시 자리", () => {
  const box = { width: 600, height: 500 };
  const sign = { width: 80, height: 20 };

  it("첫 구간이 지도를 나가는 가장자리에 두고, 화살표는 출발지를 가리킨다", () => {
    const s = originSign([{ x: 300, y: 250 }, { x: 900, y: 250 }], box, sign, [])!;
    expect(s).toEqual({ x: box.width - sign.width / 2, y: 250, angle: 0 });
  });

  it("꺾인 길이면 처음 나가는 곳이고, 방향은 그 자리에서 출발지를 본 것이다", () => {
    const s = originSign([{ x: 300, y: 250 }, { x: 300, y: 900 }, { x: -2000, y: 900 }], box, sign, [])!;
    expect(s.x).toBe(300);
    expect(s.y).toBe(box.height - sign.height / 2);
    expect(s.angle).toBeGreaterThan(90);
    expect(s.angle).toBeLessThan(180);
  });

  it("출발지가 지도 안에 보이면 표시가 없다", () => {
    expect(originSign([{ x: 300, y: 250 }, { x: 100, y: 100 }], box, sign, [])).toBeNull();
  });

  it("길이 작은 지도 밑으로 들어가면, 들어가는 자리에 작은 지도 바로 옆으로 붙인다", () => {
    const keymap = { left: 0, top: 0, right: 200, bottom: 180 };
    // 오른쪽 변으로 들어가는 길
    const side = originSign([{ x: 400, y: 100 }, { x: -500, y: 100 }], box, sign, [keymap])!;
    expect(side.y).toBe(100);
    expect(side.x - sign.width / 2).toBeGreaterThanOrEqual(keymap.right);
    expect(side.x - sign.width / 2).toBeLessThan(keymap.right + 8);
    // 아랫변으로 들어가는 길
    const below = originSign([{ x: 100, y: 400 }, { x: 100, y: -500 }], box, sign, [keymap])!;
    expect(below.x).toBe(100);
    expect(below.y - sign.height / 2).toBeGreaterThanOrEqual(keymap.bottom);
    expect(below.y - sign.height / 2).toBeLessThan(keymap.bottom + 8);
  });

  it("작은 지도 바로 아래를 지나다가 들어가는 길은, 실제로 가려지는 자리에 붙인다", () => {
    const keymap = { left: 0, top: 0, right: 200, bottom: 180 };
    // 아랫변에서 5px 아래를 서쪽으로 가다가 x=190에서 위로 꺾어 들어간다
    const s = originSign([{ x: 400, y: 185 }, { x: 190, y: 185 }, { x: 190, y: -500 }], box, sign, [keymap])!;
    expect(s.x).toBe(190);
    expect(s.y - sign.height / 2).toBeGreaterThanOrEqual(keymap.bottom);
    expect(s.y - sign.height / 2).toBeLessThan(keymap.bottom + 8);
  });

  it("출발지가 작은 지도 밑에 가려져도 표시한다", () => {
    const keymap = { left: 0, top: 0, right: 200, bottom: 180 };
    expect(originSign([{ x: 400, y: 100 }, { x: 100, y: 100 }], box, sign, [keymap])).not.toBeNull();
  });

  it("1번부터 막힌 자리면 가장자리를 따라 빈 곳을 찾는다", () => {
    const keymap = { left: 0, top: 0, right: 200, bottom: 180 };
    const s = originSign([{ x: 210, y: 90 }, { x: -500, y: 90 }], box, sign, [keymap])!;
    expect(s.x - sign.width / 2 >= keymap.right || s.y - sign.height / 2 >= keymap.bottom).toBe(true);
  });
});

describe("daysDrawing — 큰 지도에 맞출 점", () => {
  const parcel = (n: number): Parcel => ({ id: `p-${n}`, address: `주소${n}`, rowNumbers: [n], coord: at(n * 100, 0), needsCheck: false });
  const settings: RouteSettings = { origin: { address: "출발", coord: at(-20000, 0) }, date: "2026-12-15", departTime: "09:00", endMode: "return", mode: "car", inspectMinutes: 10 };

  it("필지 사이의 길은 필지 밖으로 돌아가도 담고, 출발지와 이어진 첫 · 돌아오는 구간의 길은 뺀다", () => {
    const parcels = [parcel(1), parcel(2)];
    const plan = planRoute(settings, parcels);
    // 구간: 출발지 → 첫 필지 → 둘째 필지 → 출발지. 구간마다 직선에서 벗어난 점이 있는 도로 좌표를 준다
    const bends = [at(-9000, 3000), at(150, 2500), at(-9000, -3000)];
    const coords = (id: string) => (id === "origin" ? settings.origin.coord : parcels.find((p) => p.id === id)!.coord!);
    const legs = plan.legs.map((l, i) => ({ ...l, estimated: false, path: [coords(l.from), bends[i], coords(l.to)] }));
    const d = daysDrawing(settings, [{ ...plan, legs }], parcels, { color: "#000", topDay: 0, hiddenDays: [] });
    expect(d.near).toContainEqual(bends[1]);
    expect(d.between).toEqual([[coords(legs[1].from), bends[1], coords(legs[1].to)]]);
    expect(d.near).not.toContainEqual(bends[0]);
    expect(d.near).not.toContainEqual(bends[2]);
    expect(d.near).not.toContainEqual(settings.origin.coord);
  });

  it("필지 · 차 세우는 곳 · 걷는 선을 담고 출발지와 오가는 길은 뺀다", () => {
    const parcels = [parcel(1), parcel(2)];
    const plan = planRoute(settings, parcels);
    const legs = plan.legs.map((l) => (l.to === "p-2" ? { ...l, roadEndWalk: true, roadEndCoord: at(200, -400), roadEndMeters: 400 } : l));
    const d = daysDrawing(settings, [{ ...plan, legs }], parcels, { color: "#000", topDay: 0, hiddenDays: [] });
    expect(d.near).toEqual(expect.arrayContaining([parcels[0].coord, parcels[1].coord, at(200, -400)]));
    expect(d.near).not.toContainEqual(settings.origin.coord);
  });
});

describe("spreadLabels — 작은 지도는 덮지 않는다", () => {
  it("몰려 있어도 막힌 자리에는 라벨을 놓지 않는다", () => {
    const blocked = { left: 0, top: 0, right: 200, bottom: 190 };
    const labels = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, x: 150 + (i % 6) * 6, y: 196 + Math.floor(i / 6) * 4, width: 28, height: 24 }));
    const centers = spreadLabels(labels, { blocked: [blocked] });
    for (const l of labels) {
      const c = centers.get(l.id)!;
      const over = c.x - l.width / 2 < blocked.right && c.x + l.width / 2 > blocked.left && c.y - l.height / 2 < blocked.bottom && c.y + l.height / 2 > blocked.top;
      expect(over).toBe(false);
    }
  });
});

describe("printKeymap — 4배 판정은 실제 배율의 비로 한다 (플랜 24: 두 단계 사이로도 확대한다)", () => {
  // 필지 범위의 배율이 카카오 확대 단계 사이에 걸리는 크기: 단계 차이로 셈하면 2.5배에도 '2단계'가 된다
  const availW = MAP.width * PX_PER_MM - PAPER_PADDING.left - PAPER_PADDING.right;
  const availH = MAP.height * PX_PER_MM - PAPER_PADDING.top - PAPER_PADDING.bottom;
  const side = 3.2 * availH;
  const near = [at(0, 0), at(side, 0), at(0, side), at(side, side)];
  /** 필지에 맞춘 배율이 전체에 맞춘 배율의 ratio배가 되는 출발지 (필지보다 동쪽 멀리) */
  const originFor = (ratio: number) => at((ratio * availW * side) / availH, side / 2);

  it("4배에 못 미치면 넣지 않고, 4배를 넘으면 넣는다", () => {
    for (const ratio of [2.2, 3, 3.8]) expect(printKeymap([...near, originFor(ratio)], near, MAP), `${ratio}배`).toBeNull();
    for (const ratio of [4.2, 5, 7]) expect(printKeymap([...near, originFor(ratio)], near, MAP), `${ratio}배`).not.toBeNull();
  });
});

describe("tagSpot — 작은 지도의 이름표 자리 (플랜 24: 네모 · 출발지 · 카카오 로고와 겹치지 않게)", () => {
  const box = { width: 160, height: 68 };
  const tag = { width: 38, height: 13 };
  const overlaps = (a: Rect, b: Rect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0;
  const inside = (r: Rect) => r.left >= 0 && r.top >= 0 && r.right <= box.width && r.bottom <= box.height;
  const at = (x: number, y: number, w = 14, h = 14): Rect => ({ left: x - w / 2, top: y - h / 2, right: x + w / 2, bottom: y + h / 2 });

  it("바라는 쪽이 비어 있으면 그쪽 가운데에 붙인다", () => {
    const anchor = at(80, 20, 20, 20);
    const below = tagSpot(anchor, tag, box, [], ["below", "above"]);
    expect(below.top).toBeGreaterThanOrEqual(anchor.bottom);
    expect((below.left + below.right) / 2).toBeCloseTo(80, 0);
    const above = tagSpot(at(80, 40), tag, box, [], ["above", "below"]);
    expect(above.bottom).toBeLessThanOrEqual(at(80, 40).top);
  });

  it("상자를 벗어나면 안으로 당기고, 가리키는 것은 덮지 않는다", () => {
    const corner = at(8, 60);
    const r = tagSpot(corner, tag, box, [], ["below", "above"]);
    expect(inside(r)).toBe(true);
    expect(overlaps(r, corner)).toBe(false);
  });

  it("네모 · 출발지 · 로고가 가로막으면 다른 쪽을 고른다 (가로로 긴 · 세로로 긴 · 정사각 작은 지도)", () => {
    for (const size of [{ width: 159, height: 68 }, { width: 68, height: 159 }, { width: 113, height: 113 }]) {
      const logo = { left: 0, top: size.height - 18, right: 40, bottom: size.height };
      // 출발지가 왼쪽 아래(로고 옆), 네모가 그 위쪽 가까이
      for (const [origin, frame] of [[at(20, size.height - 24), at(30, size.height - 46, 20, 20)], [at(size.width - 12, 12), at(size.width / 2, size.height / 2, 24, 24)], [at(12, 12), at(size.width - 20, size.height - 30, 20, 20)]]) {
        const big = tagSpot(frame, tag, size, [origin, logo], ["below", "above", "right", "left"]);
        const from = tagSpot(origin, tag, size, [frame, logo, big], ["above", "below", "right", "left"]);
        for (const [a, others] of [[big, [frame, origin, logo]], [from, [origin, frame, logo, big]]] as const) {
          expect(a.left >= 0 && a.top >= 0 && a.right <= size.width && a.bottom <= size.height).toBe(true);
          for (const b of others) expect(overlaps(a, b), `${JSON.stringify(size)} ${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(false);
        }
      }
    }
  });
});
