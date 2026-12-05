// 플랜 04-2 · 04-3: 확대 단계별 크기, 진행 방향 화살표, 날짜별 색과 라벨 (지도 SDK와 무관한 순수 계산)

import { describe, expect, it } from "vitest";
import { ARROW_SPACING_PX, arrowsAlong, DAY_COLORS, daysDrawing, mapScale, routeArrows } from "@/lib/core/mapDrawing";
import { offsetCoord } from "@/lib/core/roadEnd";
import { planRoute, splitPlanByDay } from "@/lib/core/route";
import { straightDistanceKm } from "@/lib/core/distance";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";

const O = { lat: 35.18, lng: 129.07 };
const east = (from: Coord, m: number) => offsetCoord(from, m, 90);
const north = (from: Coord, m: number) => offsetCoord(from, m, 0);

describe("mapScale — 확대 단계에 맞춘 선 · 화살표 · 라벨 크기", () => {
  const levels = [0.25, 1, 4, 16, 64, 256]; // 가까이 → 멀리 (화면 1px당 미터)

  it("멀리 볼수록 선 · 화살표 · 라벨이 커지지 않는다", () => {
    const sizes = levels.map(mapScale);
    for (const key of ["line", "casing", "walk", "arrow", "marker"] as const) {
      for (let i = 1; i < sizes.length; i++) expect(sizes[i][key]).toBeLessThanOrEqual(sizes[i - 1][key]);
    }
    expect(sizes[0].line).toBeGreaterThan(sizes.at(-1)!.line);
    expect(sizes[0].marker).toBeGreaterThan(sizes.at(-1)!.marker);
  });

  it("너무 얇거나 두껍지 않고, 라벨 글자는 읽을 수 있는 크기를 지킨다", () => {
    for (const s of levels.map(mapScale)) {
      expect(s.line).toBeGreaterThanOrEqual(3);
      expect(s.line).toBeLessThanOrEqual(8);
      expect(s.arrow).toBeGreaterThan(s.line * 2); // 화살표는 선보다 넉넉히 커야 방향이 읽힌다
      expect(s.casing).toBeGreaterThan(s.line);
      expect(s.marker * 13).toBeGreaterThanOrEqual(10); // 라벨 글자 13px 기준
      expect(s.marker).toBeLessThanOrEqual(1.15);
    }
  });
});

describe("arrowsAlong — 진행 방향 화살표의 위치와 각도", () => {
  const mpp = 2; // 화면 1px = 2m

  it("곧은 길에는 화면 거리로 일정한 간격마다 가는 방향을 그린다 (동쪽 0도)", () => {
    const line = [O, east(O, 1000)]; // 화면 500px
    const arrows = arrowsAlong(line, mpp);
    expect(arrows.length).toBe(Math.floor((500 - ARROW_SPACING_PX / 2) / ARROW_SPACING_PX) + 1);
    arrows.forEach((a) => expect(a.angle).toBeCloseTo(0, 0));
    const gap = straightDistanceKm(arrows[0].point, arrows[1].point) * 1000;
    expect(gap / mpp).toBeCloseTo(ARROW_SPACING_PX, 0);
  });

  it("화면 각도는 시계 방향이다: 북쪽 -90도, 남쪽 90도, 서쪽 180도", () => {
    expect(arrowsAlong([O, north(O, 400)], mpp)[0].angle).toBeCloseTo(-90, 0);
    expect(arrowsAlong([north(O, 400), O], mpp)[0].angle).toBeCloseTo(90, 0);
    expect(Math.abs(arrowsAlong([east(O, 400), O], mpp)[0].angle)).toBeCloseTo(180, 0);
  });

  it("꺾인 길에서는 그 자리의 방향을 따른다", () => {
    const corner = east(O, 400);
    const arrows = arrowsAlong([O, corner, north(corner, 400)], mpp);
    expect(arrows[0].angle).toBeCloseTo(0, 0);
    expect(arrows.at(-1)!.angle).toBeCloseTo(-90, 0);
  });

  it("화면에서 짧은 구간은 건너뛰고, 간격보다 짧지만 보이는 구간에는 가운데에 하나 둔다", () => {
    expect(arrowsAlong([O, east(O, 60)], mpp)).toEqual([]); // 30px
    const one = arrowsAlong([O, east(O, 140)], mpp); // 70px
    expect(one).toHaveLength(1);
    expect(straightDistanceKm(O, one[0].point) * 1000).toBeCloseTo(70, 0);
  });

  it("확대하면(1px당 미터가 작아지면) 화살표가 늘고, 축소하면 준다", () => {
    const line = [O, east(O, 2000)];
    expect(arrowsAlong(line, 1).length).toBeGreaterThan(arrowsAlong(line, 4).length);
  });
});

const parcel = (n: number): Parcel => ({ id: `p-${n}`, address: `주소${n}`, rowNumbers: [n], coord: east(O, n * 300), needsCheck: false });
const twenty = Array.from({ length: 20 }, (_, i) => parcel(i + 1));
const settings: RouteSettings = { origin: { address: "출발", coord: O }, date: "2026-12-05", departTime: "09:00", endMode: "return", mode: "car", inspectMinutes: 10 };
const whole = planRoute(settings, twenty);
const days = splitPlanByDay(settings, whole, twenty).map((d) => d.plan);
const MODE = "#2563eb";

describe("daysDrawing — 날짜별 색과 라벨", () => {
  it("나누지 않은 동선은 이동 수단 색이고 라벨은 순번이다", () => {
    const d = daysDrawing(settings, [whole], twenty, { color: MODE, topDay: 0, hiddenDays: [] });
    expect(new Set(d.lines.map((l) => l.color))).toEqual(new Set([MODE]));
    expect(d.labels[whole.orderIds[2]]).toEqual({ text: "3", color: MODE });
    expect(d.hiddenIds).toEqual([]);
  });

  it("나눈 동선은 날마다 색이 다르고 라벨은 일차-순번이며, 번호는 날마다 1부터다", () => {
    const d = daysDrawing(settings, days, twenty, { color: MODE, topDay: 0, hiddenDays: [] });
    expect(days).toHaveLength(2);
    expect(d.labels[days[0].orderIds[0]]).toEqual({ text: "1-1", color: DAY_COLORS[0] });
    expect(d.labels[days[1].orderIds[1]]).toEqual({ text: "2-2", color: DAY_COLORS[1] });
    expect(new Set(d.lines.map((l) => l.color))).toEqual(new Set(DAY_COLORS));
  });

  it("고른 날의 선을 맨 위에(마지막에) 그린다", () => {
    expect(daysDrawing(settings, days, twenty, { color: MODE, topDay: 0, hiddenDays: [] }).lines.at(-1)!.color).toBe(DAY_COLORS[0]);
    expect(daysDrawing(settings, days, twenty, { color: MODE, topDay: 1, hiddenDays: [] }).lines.at(-1)!.color).toBe(DAY_COLORS[1]);
  });

  it("끈 날은 선 · 라벨을 그리지 않고 그 필지를 숨기며, 지도 범위에서도 뺀다", () => {
    const d = daysDrawing(settings, days, twenty, { color: MODE, topDay: 0, hiddenDays: [1] });
    expect(new Set(d.lines.map((l) => l.color))).toEqual(new Set([DAY_COLORS[0]]));
    expect(d.hiddenIds.sort()).toEqual([...days[1].orderIds].sort());
    expect(Object.keys(d.labels).sort()).toEqual([...days[0].orderIds].sort());
    const all = daysDrawing(settings, days, twenty, { color: MODE, topDay: 0, hiddenDays: [] });
    expect(d.fitKey).not.toBe(all.fitKey);
  });

  it("고른 날만 바꾸면 지도 범위 표시값은 그대로다 (지도를 다시 맞추지 않게)", () => {
    const key = (topDay: number) => daysDrawing(settings, days, twenty, { color: MODE, topDay, hiddenDays: [] }).fitKey;
    expect(key(1)).toBe(key(0));
  });

  it("모두 끄면 출발지만 남는다", () => {
    const d = daysDrawing(settings, days, twenty, { color: MODE, topDay: 0, hiddenDays: [0, 1] });
    expect(d.lines).toEqual([]);
    expect(d.points).toEqual([O]);
  });
});

describe("routeArrows — 지도에 놓을 화살표", () => {
  const drawing = daysDrawing(settings, days, twenty, { color: MODE, topDay: 0, hiddenDays: [] });
  const priced = { ...drawing, lines: [{ kind: "road" as const, color: "#111", points: [O, east(O, 2000)] }, { kind: "walk" as const, color: "#111", points: [O, north(O, 2000)] }, { kind: "estimated" as const, color: "#111", points: [O, north(O, 2000)] }] };

  it("길찾기 구간에만 그 선의 색으로 놓는다 (추정값 · 걷는 선에는 없다)", () => {
    const arrows = routeArrows(priced.lines, 2);
    expect(arrows.length).toBeGreaterThan(0);
    arrows.forEach((a) => {
      expect(a.color).toBe("#111");
      expect(a.angle).toBeCloseTo(0, 0);
    });
  });

  it("보이는 범위를 주면 그 안의 화살표만 만든다", () => {
    const bounds = { south: O.lat - 0.001, north: O.lat + 0.001, west: O.lng, east: east(O, 500).lng };
    const inside = routeArrows(priced.lines, 2, bounds);
    expect(inside.length).toBeGreaterThan(0);
    expect(inside.length).toBeLessThan(routeArrows(priced.lines, 2).length);
    inside.forEach((a) => expect(a.point.lng).toBeLessThanOrEqual(bounds.east));
  });
});
