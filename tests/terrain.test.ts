// 플랜 18: 걷는 구간 판정 · 오르막 합계 · 그래프 점 (DESIGN 3.3 지형 보기)

import { describe, expect, it } from "vitest";
import { planRoute, reorderPlan, repricePlan } from "@/lib/core/route";
import { CLIMB_MIN_M, climbText, climbTotals, graphPoints, heightKey, heightPoints, legClimbs } from "@/lib/core/terrain";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";

const origin = { lat: 35.1, lng: 129.0 };
const at = (i: number): Coord => ({ lat: 35.1 + i * 0.001, lng: 129.0 });
const parking = { lat: 35.1025, lng: 129.001 };
const parcel = (id: string, i: number): Parcel => ({ id, address: `확인용 ${id}`, rowNumbers: [i], coord: at(i), needsCheck: false });
const parcels = [parcel("a", 1), parcel("b", 2), parcel("c", 3)];
const settings = (mode: RouteSettings["mode"], endMode: RouteSettings["endMode"] = "return"): RouteSettings => ({ origin: { address: "출발", coord: origin }, date: "2027-03-15", departTime: "09:00", endMode, mode, inspectMinutes: 10 });
const heights = (list: [Coord, number][]) => new Map(list.map(([c, h]) => [heightKey(c), h]));
/** 방문 순서를 a → b → c로 고정한 계획 (왕복은 방향을 뒤집어도 길이가 같아 계산 순서에 기대지 않는다) */
const planAbc = (s: RouteSettings) => reorderPlan(s, planRoute(s, parcels), parcels, ["a", "b", "c"]).plan;
// 출발지 10m → a 50m → b 55m → c 20m → 출발지 10m
const H = heights([[origin, 10], [at(1), 50], [at(2), 55], [at(3), 20]]);

describe("legClimbs — 걷는 구간만, 시작과 끝의 해발 차", () => {
  it("도보: 돌아오는 구간까지 모두 걷는 구간이다", () => {
    const s = settings("walk");
    const plan = planAbc(s);
    expect(plan.orderIds).toEqual(["a", "b", "c"]);
    expect(legClimbs(s, plan, parcels, H)).toEqual([
      { walked: true, rise: 40 },
      { walked: true, rise: 5 },
      { walked: true, rise: -35 },
      { walked: true, rise: -10 },
    ]);
  });

  it("대중교통: '도보 구간'만 센다. 버스 · 지하철로 오르는 구간은 세지 않는다", () => {
    const s = settings("transit");
    const base = planAbc(s);
    const plan = repricePlan(s, base, base.legs.map((_, i) => ({ ok: true as const, minutes: 5, km: 0.4, walkFallback: i === 0 })));
    expect(legClimbs(s, plan, parcels, H).map((c) => c.walked)).toEqual([true, false, false, false]);
    expect(legClimbs(s, plan, parcels, H)[0]).toEqual({ walked: true, rise: 40 });
  });

  it("자차: 차 세우는 곳(P) → 필지만 센다. 차로 오르는 구간은 세지 않는다", () => {
    const s = settings("car");
    const base = planAbc(s);
    const plan = { ...base, legs: base.legs.map((l) => (l.to === "c" ? { ...l, roadEndWalk: true, roadEndCoord: parking } : l)) };
    const withParking = new Map([...H, [heightKey(parking), 5]]);
    expect(legClimbs(s, plan, parcels, withParking)).toEqual([{ walked: false }, { walked: false }, { walked: true, rise: 15 }, { walked: false }]);
  });

  it("자차에서 걸어야 하는데 P를 모르면 '오르막 모름'이다", () => {
    const s = settings("car");
    const base = planAbc(s);
    const plan = { ...base, legs: base.legs.map((l) => (l.to === "c" ? { ...l, roadEndWalk: true } : l)) };
    expect(legClimbs(s, plan, parcels, H)[2]).toEqual({ walked: true, rise: null, noParking: true });
  });

  it("해발을 못 받은 지점이 낀 구간은 0m로 치지 않고 값이 없다", () => {
    const s = settings("walk");
    const plan = planAbc(s);
    const climbs = legClimbs(s, plan, parcels, heights([[origin, 10], [at(1), 50], [at(3), 20]]));
    expect(climbs.map((c) => (c.walked ? c.rise : "-"))).toEqual([40, null, null, -10]);
  });
});

describe("climbTotals — 10m 이상인 것만 더한다", () => {
  it("기준은 10m이고, 작은 오르내림은 빼고 센다", () => {
    expect(CLIMB_MIN_M).toBe(10);
    expect(climbTotals([{ walked: true, rise: 40 }, { walked: true, rise: 9 }, { walked: true, rise: -35 }, { walked: true, rise: -10 }, { walked: false }])).toEqual({ walked: 4, up: 40, down: 45, noParking: 0, missing: 0 });
  });

  it("P를 모르는 곳과 해발을 못 받은 곳은 따로 센다", () => {
    expect(climbTotals([{ walked: true, rise: null, noParking: true }, { walked: true, rise: null }, { walked: true, rise: 12 }])).toEqual({ walked: 3, up: 12, down: 0, noParking: 1, missing: 1 });
  });
});

describe("heightPoints — 해발을 물을 지점", () => {
  it("출발지 · 방문 필지, 자차면 P까지. 같은 좌표는 한 번만", () => {
    const s = settings("car");
    const base = planAbc(s);
    const plan = { ...base, legs: base.legs.map((l) => (l.to === "c" ? { ...l, roadEndWalk: true, roadEndCoord: parking } : l)) };
    expect(heightPoints(s, [plan, plan], parcels)).toEqual([origin, at(1), at(2), at(3), parking]);
  });

  it("도보 · 대중교통에는 P가 없다", () => {
    const s = settings("walk");
    expect(heightPoints(s, [planAbc(s)], parcels)).toEqual([origin, at(1), at(2), at(3)]);
  });
});

describe("graphPoints — 가로축은 방문 순서", () => {
  it("출발지(0) → 필지 → 돌아온 출발지. 해발을 모르면 null", () => {
    const s = settings("walk");
    const plan = planAbc(s);
    expect(graphPoints(s, plan, parcels, heights([[origin, 10], [at(1), 50], [at(3), 20]]))).toEqual([
      { id: "origin", order: 0, height: 10 },
      { id: "a", order: 1, height: 50, rise: 40, walkedUp: true },
      { id: "b", order: 2, height: null },
      { id: "c", order: 3, height: 20 },
      { id: "origin", order: 4, height: 10 },
    ]);
  });

  it("자차는 도착한 필지에 오른 높이만 적고, 선(차로 온 길)은 오르막으로 긋지 않는다", () => {
    const s = settings("car");
    const base = planAbc(s);
    const plan = { ...base, legs: base.legs.map((l) => (l.to === "c" ? { ...l, roadEndWalk: true, roadEndCoord: parking } : l)) };
    const points = graphPoints(s, plan, parcels, new Map([...H, [heightKey(parking), 5]]));
    expect(points[3]).toEqual({ id: "c", order: 3, height: 20, rise: 15 });
    expect(points.filter((p) => p.rise !== undefined)).toHaveLength(1);
  });

  it("마지막 필지에서 끝나면 돌아오는 점이 없다", () => {
    const s = settings("walk", "lastParcel");
    expect(graphPoints(s, planAbc(s), parcels, H).map((p) => p.id)).toEqual(["origin", "a", "b", "c"]);
  });
});

describe("climbText — 걸어서 오르내린 합계의 글", () => {
  const totals = { walked: 3, up: 170, down: 158, noParking: 0, missing: 0 };

  it("오르막 · 내리막 합계를 적는다", () => {
    expect(climbText(totals)).toBe("걸어서 ↑170m ↓158m");
  });

  it("걷는 구간이 없으면 빈 글", () => {
    expect(climbText({ walked: 0, up: 0, down: 0, noParking: 0, missing: 0 })).toBe("");
  });

  it("P를 모르는 곳은 따로 적고, 잰 곳이 없으면 0m라고 하지 않는다", () => {
    expect(climbText({ walked: 3, up: 12, down: 0, noParking: 2, missing: 0 })).toBe("걸어서 ↑12m ↓0m · 오르막 모름 2곳");
    expect(climbText({ walked: 1, up: 0, down: 0, noParking: 1, missing: 0 })).toBe("오르막 모름 1곳");
  });

  it("해발을 못 받아 빠진 구간이 있으면 알리고, 하나도 못 받았으면 적지 않는다", () => {
    expect(climbText({ ...totals, missing: 1 })).toBe("걸어서 ↑170m ↓158m (일부 빠짐)");
    expect(climbText({ walked: 2, up: 0, down: 0, noParking: 0, missing: 2 })).toBe("");
  });
});
