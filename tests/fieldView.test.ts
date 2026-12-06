// 플랜 09-3 ~ 09-5: 날짜 구역 · 구간 하나씩 보기 · 차 세우는 곳

import { describe, expect, it } from "vitest";
import { initialMemory, applyAnswers, pendingRequests, reorderResult, splitResult, type CheckingResult } from "@/lib/core/legMemory";
import { daysDrawing } from "@/lib/core/mapDrawing";
import { BAND_PX, dayZone, dimPolygons, ZONE_PX } from "@/lib/core/mapFocus";
import { offsetCoord } from "@/lib/core/roadEnd";
import { planRoute, repricePlan, splitPlanByDay, type LegActual, type Timetable } from "@/lib/core/route";
import { stepInfo } from "@/lib/core/stepView";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";

const O = { lat: 35.18, lng: 129.07 };
const at = (e: number, n: number) => offsetCoord(offsetCoord(O, e, 90), n, 0);
const parcel = (i: number, e: number, n: number): Parcel => ({ id: `p-${i}`, address: `주소${i}`, rowNumbers: [i], coord: at(e, n), needsCheck: false });
const settings = (over: Partial<RouteSettings> = {}): RouteSettings => ({ origin: { address: "출발", coord: O }, date: "2026-12-06", departTime: "09:00", endMode: "return", mode: "car", inspectMinutes: 10, ...over });

const inRing = (p: Coord, ring: Coord[]) => ring.reduce((inside, a, i) => {
  const b = ring[(i + 1) % ring.length];
  return a.lat > p.lat !== b.lat > p.lat && p.lng < a.lng + ((p.lat - a.lat) / (b.lat - a.lat)) * (b.lng - a.lng) ? !inside : inside;
}, false);

describe("dayZone — 그날 필지를 감싸는 둥근 면", () => {
  const MPP = 5;
  const r = ZONE_PX * MPP;
  it.each<[string, Coord[]]>([
    ["하나", [at(0, 0)]],
    ["둘", [at(0, 0), at(1000, 0)]],
    ["한 줄로 셋", [at(0, 0), at(500, 0), at(1000, 0)]],
    ["흩어진 여럿", [at(0, 0), at(900, 100), at(400, 800), at(500, 300), at(-300, 500)]],
    ["같은 좌표 여러 개", [at(0, 0), at(0, 0), at(0, 0)]],
  ])("%s: 모든 필지가 둘레까지 면 안에 든다", (_, points) => {
    const ring = dayZone(points, MPP);
    for (const p of points) {
      expect(inRing(p, ring)).toBe(true);
      for (const bearing of [0, 90, 180, 270]) expect(inRing(offsetCoord(p, r * 0.8, bearing), ring)).toBe(true);
    }
    expect(inRing(offsetCoord(points[0], 20 * r, 225), ring)).toBe(false);
  });
  it("필지가 없으면 면이 없다", () => {
    expect(dayZone([], MPP)).toEqual([]);
  });
});

const parcels = [parcel(1, 1000, 0), parcel(2, 2000, 0), parcel(3, 3000, 0), parcel(4, 4000, 0)];
const road = at(2000, -400); // p-2 아래의 도로 끝
function carResult(timetableEnd = false): CheckingResult {
  const s = settings({ endMode: "lastParcel" });
  const n = parcels.length + 1;
  const grid = <T,>(f: (i: number, j: number) => T) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => f(i, j)));
  const table: Timetable = { minutes: grid((i, j) => Math.abs(i - j) * 3), km: grid((i, j) => Math.abs(i - j)), estimated: grid(() => false), ...(timetableEnd ? { roadEnds: [{ index: 2, coord: road, meters: 400 }] } : {}) };
  const base = planRoute(s, parcels, table);
  const plan = repricePlan(s, base, base.legs.map((l): LegActual => ({ ok: true, minutes: 3, km: 1, endGapMeters: l.to === "p-2" && !timetableEnd ? 400 : 3, path: [O, l.to === "p-2" ? road : at(0, 0)] })));
  return { calc: 1, settings: s, parcels, plan, days: null, dayIndex: 0, memory: initialMemory(plan) };
}
const parkingOf = (r: CheckingResult) => daysDrawing(r.settings, r.days ?? [r.plan], r.parcels, { color: "#000", topDay: 0, hiddenDays: [] }).parking;
const answered = (r: CheckingResult) => applyAnswers(r, r.calc, pendingRequests(r).map((request) => ({ request, actual: { ok: true, minutes: 4, km: 1, endGapMeters: 3, path: [...request.points] } as LegActual })));

describe("차 세우는 곳", () => {
  it.each([["시간표 단계에서 옮긴 필지", true], ["구간 조회에서 알아낸 필지", false]])("%s: 도로 끝 좌표가 구간에 남아 표시된다", (_, fromTable) => {
    const r = carResult(fromTable);
    expect(r.plan.legs.find((l) => l.to === "p-2")?.roadEndCoord).toEqual(road);
    expect(parkingOf(r)).toEqual([{ id: "p-2", coord: road, meters: 400 }]);
  });

  it("순서를 바꾸거나 나눈 뒤에도 남는다", () => {
    const moved = reorderResult(carResult(true), 1, 3);
    expect(parkingOf(moved).map((p) => p.coord)).toEqual([road]);
    expect(parkingOf(answered(moved)).map((p) => p.coord)).toEqual([road]);
    const r = carResult(true);
    const days = splitPlanByDay(r.settings, r.plan, r.parcels, 2).map((d) => d.plan);
    expect(parkingOf({ ...r, days }).map((p) => p.id)).toEqual(["p-2"]);
  });

  it("도로 끝 좌표를 모르면(도로를 못 찾음 · 조회 실패) 표시하지 않는다", () => {
    const s = settings();
    const n = parcels.length + 1;
    const grid = (v: number) => Array.from({ length: n }, () => Array.from({ length: n }, () => v));
    const plan = planRoute(s, parcels, { minutes: grid(1), km: grid(1), estimated: Array.from({ length: n }, () => Array.from({ length: n }, () => true)), noRoad: [2] });
    expect(plan.legs.some((l) => l.roadEndWalk)).toBe(true);
    expect(parkingOf({ calc: 1, settings: s, parcels, plan, days: null, dayIndex: 0, memory: initialMemory(plan) })).toEqual([]);
  });

  it("나눈 동선의 splitResult에서도 좌표가 이어진다", () => {
    const many = Array.from({ length: 22 }, (_, i) => parcel(i + 1, (i + 1) * 200, 0));
    const s = settings();
    const base = planRoute(s, many);
    const plan = repricePlan(s, base, base.legs.map((l): LegActual => ({ ok: true, minutes: 3, km: 1, endGapMeters: l.to === "p-20" ? 300 : 3, path: [O, l.to === "p-20" ? road : O] })));
    const split = splitResult({ calc: 1, settings: s, parcels: many, plan, days: null, dayIndex: 0, memory: initialMemory(plan) });
    expect(parkingOf(split).map((p) => p.id)).toEqual(["p-20"]);
  });
});

describe("구간 하나씩 보기", () => {
  const r = carResult();
  const back = settings();
  const loop = planRoute(back, parcels);

  it("첫 구간: 출발지에서 1번까지, 이전은 없다", () => {
    const info = stepInfo(r.settings, r.plan, parcels, 0)!;
    expect([info.fromOrder, info.toOrder, info.hasPrev, info.hasNext]).toEqual([0, 1, false, true]);
    expect(info.from.name).toBe("출발지");
  });
  it("돌아오지 않는 설정의 마지막 구간에서 다음은 없다", () => {
    const info = stepInfo(r.settings, r.plan, parcels, 3)!;
    expect([info.toOrder, info.hasNext]).toEqual([4, false]);
  });
  it("출발지로 돌아오는 구간", () => {
    const info = stepInfo(back, loop, parcels, 4)!;
    expect([info.fromOrder, info.toOrder, info.to.name, info.hasNext]).toEqual([4, null, "출발지", false]);
  });
  it("걸어야 하는 필지는 도로 끝까지의 도보 거리를 함께, 맞출 범위에 필지도 넣는다", () => {
    const i = r.plan.legs.findIndex((l) => l.to === "p-2");
    const info = stepInfo(r.settings, r.plan, parcels, i)!;
    expect(info.walkMeters).toBe(400);
    expect(info.focus).toContainEqual(parcels[1].coord);
    expect(info.focus).toContainEqual(road);
  });
  it("범위를 벗어난 번호는 없다", () => {
    expect(stepInfo(r.settings, r.plan, parcels, -1)).toBeNull();
    expect(stepInfo(r.settings, r.plan, parcels, 4)).toBeNull();
  });

  it("그리기: 지금 구간만 진하고 지난 · 남은 구간은 흐리며, 지도는 지금 구간에 맞춘다. 다른 날은 그리지 않는다", () => {
    const days = splitPlanByDay(back, loop, parcels, 2).map((d) => d.plan);
    const d = daysDrawing(back, days, parcels, { color: "#000", topDay: 1, hiddenDays: [], step: { day: 1, index: 1 } });
    expect(Object.keys(d.labels).sort()).toEqual([...days[1].orderIds].sort());
    // 지금 구간은 맨 위(마지막)에 그린다
    expect(d.lines.map((l) => l.fade)).toEqual(["done", "next", undefined]);
    expect(d.points).toEqual(stepInfo(back, days[1], parcels, 1)!.focus);
    expect(d.fitKey).not.toBe(daysDrawing(back, days, parcels, { color: "#000", topDay: 1, hiddenDays: [], step: { day: 1, index: 2 } }).fitKey);
    expect([d.labels[days[1].orderIds[0]].faded, d.labels[days[1].orderIds[1]].faded]).toEqual([false, false]);
  });
});

describe("PR #22 리뷰", () => {
  const bearings = Array.from({ length: 72 }, (_, i) => i * 5);

  it("날짜 구역의 둘레는 어느 방향으로도 비지 않는다 (둥근 모서리)", () => {
    const ring = dayZone([at(0, 0)], 5);
    for (const b of bearings) expect(inRing(offsetCoord(at(0, 0), ZONE_PX * 5 * 0.95, b), ring), `${b}도`).toBe(true);
  });

  it("흐리게의 지점 둘레는 어느 방향으로도 밝다", () => {
    const polygons = dimPolygons([], [at(0, 0)], 5);
    const dim = (p: Coord) => polygons.some((rings) => rings.filter((r) => inRing(p, r)).length % 2 === 1);
    for (const b of bearings) expect(dim(offsetCoord(at(0, 0), BAND_PX * 5 * 0.93, b)), `${b}도`).toBe(false);
  });

  it.each([["길찾기에 실패해 추정값인 구간", { ok: false } as LegActual], ["길 좌표 없이 시간만 받은 구간", { ok: true, minutes: 3, km: 1 } as LegActual]])(
    "%s이라도 도로 끝을 알면 거기서 필지까지 걷는 선을 그린다",
    (_, actual) => {
      const r = carResult(true);
      const base = planRoute(r.settings, parcels, { minutes: grid(3), km: grid(1), estimated: grid(true), roadEnds: [{ index: 2, coord: road, meters: 400 }] });
      const plan = repricePlan(r.settings, base, base.legs.map(() => actual));
      const drawn = daysDrawing(r.settings, [plan], parcels, { color: "#000", topDay: 0, hiddenDays: [] });
      expect(drawn.lines.filter((l) => l.kind === "walk").map((l) => l.points)).toEqual([[road, parcels[1].coord]]);
      // 지도를 맞추는 범위에도 도로 끝(P)이 들어간다
      expect(drawn.points).toContainEqual(road);
      expect(drawn.parking.map((p) => p.coord)).toEqual([road]);
    },
  );
});
const grid = <T,>(v: T) => Array.from({ length: parcels.length + 1 }, () => Array.from({ length: parcels.length + 1 }, () => v));
