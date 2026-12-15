// 플랜 20: 인쇄 지도의 필지 확대 + 작은 전체 지도 (지도 SDK와 무관한 순수 계산)

import { describe, expect, it } from "vitest";
import { spreadLabels } from "@/lib/core/mapLabels";
import { daysDrawing } from "@/lib/core/mapDrawing";
import { KEYMAP_AREA_MM2, KEYMAP_LONG_MM, KEYMAP_SHORT_MM, originSign, PAPER_PADDING, printKeymap } from "@/lib/core/printKeymap";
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

  it("폭이 좁으면 이름표를 두 줄로 쓰고, 상자는 이름표까지다", () => {
    const narrow = printKeymap([...near, at(0, -200000)], near, MAP)!;
    const wide = printKeymap([...near, at(-200000, 0)], near, MAP)!;
    expect([narrow.labelLines, wide.labelLines]).toEqual([2, 1]);
    expect(narrow.box.height).toBeGreaterThan(narrow.size.height);
    expect(narrow.box.width).toBe(narrow.size.width);
  });
});

describe("printKeymap — 필지를 가리지 않는 여백", () => {
  const near = cluster(30);
  const maps = [MAP, { width: 194, height: 70 }, { width: 194, height: 150 }];
  const directions: [number, number][] = [[-20000, 0], [0, -20000], [-20000, -20000]];

  it("위나 왼쪽 가운데 한 쪽만 비우고, 그만큼이면 맞춘 점이 모두 작은 지도 밖이다", () => {
    for (const map of maps) {
      for (const [e, n] of directions) {
        const k = printKeymap([...near, at(e, n)], near, map)!;
        const right = (k.box.left + k.box.width) * PX_PER_MM;
        const bottom = (k.box.top + k.box.height) * PX_PER_MM;
        if (k.side === "top") {
          expect(k.padding.top).toBeGreaterThanOrEqual(bottom);
          expect(k.padding.left).toBe(PAPER_PADDING.left);
        } else {
          expect(k.padding.left).toBeGreaterThanOrEqual(right);
          expect(k.padding.top).toBe(PAPER_PADDING.top);
        }
      }
    }
  });

  it("큰 지도가 덜 작아지는 쪽을 비운다: 낮고 넓은 칸에서는 왼쪽, 좁고 높은 칸에서는 위", () => {
    const all = [...near, at(-20000, -20000)];
    expect(printKeymap(all, near, { width: 194, height: 80 })!.side).toBe("left");
    expect(printKeymap(all, near, { width: 80, height: 194 })!.side).toBe("top");
  });
});

describe("originSign — '출발지 쪽' 표시 자리", () => {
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

  it("작은 지도에 걸리면 가장자리를 따라 비켜 놓는다", () => {
    const keymap = { left: 0, top: 0, right: 200, bottom: 180 };
    for (const origin of [{ x: -500, y: 90 }, { x: 100, y: -500 }, { x: -200, y: -150 }]) {
      const s = originSign([{ x: 300, y: 250 }, origin], box, sign, [keymap])!;
      const clear = s.x - sign.width / 2 >= keymap.right || s.y - sign.height / 2 >= keymap.bottom;
      expect(clear).toBe(true);
      const onEdge = s.x === sign.width / 2 || s.x === box.width - sign.width / 2 || s.y === sign.height / 2 || s.y === box.height - sign.height / 2;
      expect(onEdge).toBe(true);
    }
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
