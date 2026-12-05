// 플랜 04-5-2: 지도에서 끌어 교환하기 — 교환 · 놓는 자리 판정 · 지도 위치 지키기

import { describe, expect, it } from "vitest";
import { applyAnswers, initialMemory, pendingLegCount, pendingRequests, splitResult, swapResult, type CheckingResult } from "@/lib/core/legMemory";
import { daysDrawing } from "@/lib/core/mapDrawing";
import { dropTarget, labelUnder, type LabelHit } from "@/lib/core/mapDrag";
import { planRoute, repricePlan, splitPlanByDay, swapInOrder, type LegActual } from "@/lib/core/route";
import type { Parcel, RouteSettings } from "@/lib/core/types";

describe("swapInOrder — 두 자리만 맞바꾼다", () => {
  const ids = ["a", "b", "c", "d", "e"];
  it.each<[number, number, string]>([
    [1, 2, "acbde"],
    [0, 4, "ebcda"],
    [4, 0, "ebcda"],
    [2, 2, "abcde"],
    [-1, 2, "abcde"],
    [1, 5, "abcde"],
  ])("%i ↔ %i → %s", (a, b, expected) => {
    expect(swapInOrder(ids, a, b).join("")).toBe(expected);
    expect(ids.join("")).toBe("abcde");
  });
});

const ORIGIN = { lat: 35.18, lng: 129.07 };
const parcel = (n: number): Parcel => ({ id: `p-${n}`, address: `주소${n}`, rowNumbers: [n], coord: { lat: ORIGIN.lat + n * 0.004, lng: ORIGIN.lng + (n % 3) * 0.004 }, needsCheck: false });
const settings: RouteSettings = { origin: { address: "출발", coord: ORIGIN }, date: "2026-12-06", departTime: "09:00", endMode: "return", mode: "car", inspectMinutes: 10 };
function make(count: number, roadEndId = ""): CheckingResult {
  const parcels = Array.from({ length: count }, (_, i) => parcel(i + 1));
  const base = planRoute(settings, parcels);
  const plan = repricePlan(settings, base, base.legs.map((l): LegActual => ({ ok: true, minutes: 5, km: 1, endGapMeters: l.to === roadEndId ? 400 : 3, path: [ORIGIN, ORIGIN] })));
  return { calc: 1, settings, parcels, plan, days: null, dayIndex: 0, memory: initialMemory(plan) };
}
const answered = (r: CheckingResult) => applyAnswers(r, r.calc, pendingRequests(r).map((request) => ({ request, actual: { ok: true, minutes: 6, km: 1, path: [...request.points] } as LegActual })));
const visitsOnce = (r: CheckingResult) => expect((r.days ?? [r.plan]).flatMap((p) => p.orderIds).sort()).toEqual(r.parcels.map((p) => p.id).sort());

describe("swapResult — 하루 안에서", () => {
  const before = make(8);
  const [a, b] = [before.plan.orderIds[1], before.plan.orderIds[6]];
  const after = swapResult(before, a, b);

  it("두 필지만 자리를 바꾸고, 새 구간은 최대 4개가 확인 중이 된다", () => {
    expect(after.plan.orderIds).toEqual(swapInOrder(before.plan.orderIds, 1, 6));
    expect(pendingLegCount(after)).toBe(4);
    expect(after.plan.manual).toBe(true);
    visitsOnce(after);
  });

  it("같은 필지나 모르는 필지면 그대로다", () => {
    expect(swapResult(before, a, a)).toBe(before);
    expect(swapResult(before, a, "없음")).toBe(before);
  });
});

describe("swapResult — 다른 날 사이에서", () => {
  const split = answered(splitResult(make(22)));
  const [a, b] = [split.days![0].orderIds[2], split.days![1].orderIds[1]];
  const after = swapResult(split, a, b);

  it("두 날의 필지 수는 그대로이고 모든 필지가 정확히 한 번씩이다", () => {
    expect(after.days!.map((d) => d.orderIds.length)).toEqual([18, 4]);
    expect(after.days![0].orderIds[2]).toBe(b);
    expect(after.days![1].orderIds[1]).toBe(a);
    expect(pendingLegCount(after)).toBe(4);
    visitsOnce(after);
  });

  it("도로 끝에서 걸어야 하는 필지는 날을 옮겨도 그 표시와 도로 끝을 지킨다", () => {
    const target = split.days![0].orderIds[2];
    const walking = answered(splitResult(make(22, target)));
    const moved = swapResult(walking, target, walking.days![1].orderIds[1]);
    expect(moved.days![1].legs.find((l) => l.to === target)?.roadEndWalk).toBe(true);
    const toTarget = pendingRequests(moved).find((q) => q.leg.to === target)!;
    expect(toTarget.points[1]).toEqual(walking.memory.roadEnds.get(target));
  });
});

describe("순서를 바꿔도 지도를 다시 맞추지 않는다", () => {
  const draw = (r: CheckingResult, hiddenDays: number[] = []) => daysDrawing(r.settings, r.days ?? [r.plan], r.parcels, { color: "#000", topDay: 0, hiddenDays });

  it("보이는 필지가 같으면 경로 모양이 바뀌어도 맞춤 값이 같다", () => {
    const before = make(8);
    before.plan.legs[0].path = [ORIGIN, { lat: 35.5, lng: 129.5 }, before.parcels[0].coord!];
    expect(draw(swapResult(before, before.plan.orderIds[0], before.plan.orderIds[5])).fitKey).toBe(draw(before).fitKey);
  });

  it("날을 끄면 맞춤 값이 달라진다", () => {
    const split = splitResult(make(22));
    expect(draw(split, [0]).fitKey).not.toBe(draw(split).fitKey);
  });
});

describe("놓는 자리 판정 (화면 px)", () => {
  const hit = (id: string, x: number, y: number): LabelHit => ({ id, center: { x, y: y - 24 }, point: { x, y }, width: 38, height: 22 });
  const hits = [hit("a", 100, 100), hit("b", 200, 100), hit("c", 230, 100)];

  it("라벨이나 그 점 가까이에서 가장 가까운 것을 받는다", () => {
    expect(dropTarget({ x: 205, y: 70 }, hits, "a")).toBe("b");
    expect(dropTarget({ x: 232, y: 110 }, hits, "a")).toBe("c");
  });
  it("끌던 라벨 자신과 먼 곳은 받지 않는다", () => {
    expect(dropTarget({ x: 100, y: 76 }, hits, "a")).toBeNull();
    expect(dropTarget({ x: 400, y: 400 }, hits, "a")).toBeNull();
  });
  it("누른 자리의 라벨 · 점을 찾는다. 손가락은 넉넉하게 본다", () => {
    expect(labelUnder({ x: 100, y: 76 }, hits, false)?.id).toBe("a");
    expect(labelUnder({ x: 103, y: 102 }, hits, false)?.id).toBe("a");
    expect(labelUnder({ x: 100, y: 55 }, hits, false)).toBeNull();
    expect(labelUnder({ x: 100, y: 55 }, hits, true)?.id).toBe("a");
    expect(labelUnder({ x: 150, y: 150 }, hits, true)).toBeNull();
  });
});

describe("새 구간 없이 순서만 바뀌는 교환 (PR #18 리뷰)", () => {
  it("한 곳씩인 두 날을 맞바꾸면 모든 구간을 이미 알아도 바뀐다", () => {
    const base = make(2);
    const days = splitPlanByDay(base.settings, base.plan, base.parcels, 1);
    const split = answered({ ...base, days: days.map((d) => ({ ...d.plan, legs: d.plan.legs.map((l) => (l.estimated ? { ...l, pending: true } : l)) })), memory: { ...base.memory, failed: new Set() } });
    const [a, b] = [split.days![0].orderIds[0], split.days![1].orderIds[0]];
    const after = swapResult(split, a, b);
    expect(after.days!.map((d) => d.orderIds)).toEqual([[b], [a]]);
    expect(pendingLegCount(after)).toBe(0);
  });
});
