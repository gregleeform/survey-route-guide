// 플랜 18-2: 지도에 그릴 높낮이 — 번호 아래 해발, 걸어 오르는 구간의 ▲ 칩과 화살표 (DESIGN 3.3)

import { describe, expect, it } from "vitest";
import { daysDrawing, routeArrows } from "@/lib/core/mapDrawing";
import { labelSize } from "@/lib/core/mapLabels";
import { planRoute, reorderPlan } from "@/lib/core/route";
import { heightKey } from "@/lib/core/terrain";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";

const origin = { lat: 35.1, lng: 129.0 };
const at = (i: number): Coord => ({ lat: 35.1 + i * 0.004, lng: 129.0 });
const parking = { lat: 35.11, lng: 129.001 };
const parcel = (id: string, i: number): Parcel => ({ id, address: `확인용 ${id}`, rowNumbers: [i], coord: at(i), needsCheck: false });
const parcels = [parcel("a", 1), parcel("b", 2), parcel("c", 3)];
const settings = (mode: RouteSettings["mode"]): RouteSettings => ({ origin: { address: "출발", coord: origin }, date: "2027-03-15", departTime: "09:00", endMode: "return", mode, inspectMinutes: 10 });
const planAbc = (s: RouteSettings) => reorderPlan(s, planRoute(s, parcels), parcels, ["a", "b", "c"]).plan;
// 출발지 10 → a 50(▲40) → b 55(5, 작음) → c 20(▽) → 출발지 10
const heights = new Map<string, number | null>([[heightKey(origin), 10], [heightKey(at(1)), 50], [heightKey(at(2)), 55], [heightKey(at(3)), 20], [heightKey(parking), 5]]);
const options = { color: "#123456", topDay: 0, hiddenDays: [] as number[] };

describe("daysDrawing — 높낮이", () => {
  it("해발을 안 주면 아무것도 달라지지 않는다", () => {
    const s = settings("walk");
    const d = daysDrawing(s, [planAbc(s)], parcels, options);
    expect(d.climbs).toEqual([]);
    expect(Object.values(d.labels).every((l) => !("elevation" in l))).toBe(true);
    expect(d.lines.some((l) => l.climb)).toBe(false);
  });

  it("번호 라벨에 해발을 담고, 10m 이상 걸어 오르는 구간에만 칩 · 화살표 표시를 단다", () => {
    const s = settings("walk");
    const d = daysDrawing(s, [planAbc(s)], parcels, { ...options, heights });
    expect([d.labels.a.elevation, d.labels.b.elevation, d.labels.c.elevation]).toEqual([50, 55, 20]);
    expect(d.climbs).toEqual([{ rise: 40, color: "#123456", point: { lat: expect.closeTo(35.102, 5), lng: 129 } }]);
    expect(d.lines.map((l) => !!l.climb)).toEqual([true, false, false, false]);
  });

  it("자차는 차 세우는 곳 → 필지의 걷는 선에만 단다 (차로 오르는 길에는 없다)", () => {
    const s = settings("car");
    const base = planAbc(s);
    const plan = { ...base, legs: base.legs.map((l) => (l.to === "c" ? { ...l, roadEndWalk: true, roadEndCoord: parking } : l)) };
    const d = daysDrawing(s, [plan], parcels, { ...options, heights });
    expect(d.climbs.map((c) => c.rise)).toEqual([15]);
    expect(d.lines.filter((l) => l.climb).map((l) => l.kind)).toEqual(["walk"]);
    expect(d.climbs[0].point.lat).toBeCloseTo((parking.lat + at(3).lat) / 2, 5);
  });

  it("자차는 P의 글에도 오르는 높이를 담는다 — 걷는 선이 짧아 칩이 P를 덮으므로, P를 보일 때는 칩 대신 P에 적는다", () => {
    const s = settings("car");
    const base = planAbc(s);
    const plan = { ...base, legs: base.legs.map((l) => (l.to === "c" ? { ...l, roadEndWalk: true, roadEndCoord: parking, roadEndMeters: 300 } : l)) };
    const d = daysDrawing(s, [plan], parcels, { ...options, heights });
    expect(d.parking).toEqual([{ id: "c", coord: parking, meters: 300, rise: 15 }]);
    expect(d.climbs[0].atParking).toBe(true);
    // 도보에는 P가 없다
    const walk = daysDrawing(settings("walk"), [planAbc(settings("walk"))], parcels, { ...options, heights });
    expect(walk.climbs.some((c) => c.atParking)).toBe(false);
  });

  it("해발을 모르는 지점의 번호에는 적지 않는다", () => {
    const s = settings("walk");
    const d = daysDrawing(s, [planAbc(s)], parcels, { ...options, heights: new Map([[heightKey(at(1)), 50]]) });
    expect(d.labels.a.elevation).toBe(50);
    expect("elevation" in d.labels.b).toBe(false);
    expect(d.climbs).toEqual([]);
  });

  it("꺼 둔 날에는 칩이 없고, 구간 하나씩 보기에서는 지금 구간의 칩만 남는다", () => {
    const s = settings("walk");
    const plan = planAbc(s);
    expect(daysDrawing(s, [plan], parcels, { ...options, hiddenDays: [0], heights }).climbs).toEqual([]);
    expect(daysDrawing(s, [plan], parcels, { ...options, heights, step: { day: 0, index: 0 } }).climbs).toHaveLength(1);
    expect(daysDrawing(s, [plan], parcels, { ...options, heights, step: { day: 0, index: 1 } }).climbs).toEqual([]);
  });
});

describe("routeArrows — 걸어 오르는 선", () => {
  const points = [origin, { lat: 35.11, lng: 129.0 }];
  it("오르는 선의 화살표는 표시가 붙고, 자차의 걷는 선에도 오를 때만 화살표가 생긴다", () => {
    const up = routeArrows([{ kind: "walk", points, color: "#000", climb: true }], 2);
    expect(up.length).toBeGreaterThan(0);
    expect(up.every((a) => a.climb)).toBe(true);
    expect(routeArrows([{ kind: "walk", points, color: "#000" }], 2)).toEqual([]);
    expect(routeArrows([{ kind: "road", points, color: "#000" }], 2).some((a) => a.climb)).toBe(false);
  });
});

describe("labelSize — 해발이 붙은 라벨", () => {
  it("해발이 있으면 아래 칸만큼 커지고, 긴 숫자면 넓어진다. 없으면 그대로", () => {
    const plain = labelSize("3", 1);
    const tagged = labelSize("3", 1, 84);
    expect(tagged.height).toBeGreaterThan(plain.height);
    expect(tagged.width).toBeGreaterThanOrEqual(plain.width);
    expect(labelSize("3", 1, 1234).width).toBeGreaterThan(tagged.width);
    expect(labelSize("3", 1, undefined)).toEqual(plain);
  });
});
