// 플랜 04-5-4: 작은 창 — 앞 · 뒤 순서로, 다른 날로 옮기기(가장 적게 돌아가는 자리에, 빈 날은 합침)

import { describe, expect, it } from "vitest";
import { applyAnswers, initialMemory, mergeResult, moveDayResult, pendingLegCount, pendingRequests, splitResult, stepResult, undoResult, type CheckingResult } from "@/lib/core/legMemory";
import { cheapestInsert, planRoute, repricePlan, type LegActual } from "@/lib/core/route";
import type { Parcel, RouteSettings } from "@/lib/core/types";

const ORIGIN = { lat: 35.0, lng: 129.0 };
const at = (n: number, north: number): Parcel => ({ id: `p-${n}`, address: `주소${n}`, rowNumbers: [n], coord: { lat: ORIGIN.lat + north * 0.01, lng: ORIGIN.lng }, needsCheck: false });
const settings = (endMode: RouteSettings["endMode"] = "return"): RouteSettings => ({ origin: { address: "출발", coord: ORIGIN }, date: "2026-12-06", departTime: "09:00", endMode, mode: "car", inspectMinutes: 10 });

describe("cheapestInsert — 직선거리로 가장 적게 돌아가는 자리", () => {
  const parcels = [at(1, 1), at(2, 2), at(3, 4), at(9, 3), at(8, 6), at(7, 0.5)];
  const order = ["p-1", "p-2", "p-3"];
  it("사이에 있으면 사이에 끼운다", () => {
    expect(cheapestInsert(settings("lastParcel"), parcels, order, "p-9")).toBe(2);
    expect(cheapestInsert(settings("lastParcel"), parcels, order, "p-7")).toBe(0);
  });
  it("돌아오지 않는 설정에서 가장 먼 곳은 맨 뒤다", () => {
    expect(cheapestInsert(settings("lastParcel"), parcels, order, "p-8")).toBe(3);
  });
  it("빈 날이면 첫 자리다", () => {
    expect(cheapestInsert(settings(), parcels, [], "p-9")).toBe(0);
  });
});

function make(count: number, roadEndId = ""): CheckingResult {
  const parcels = Array.from({ length: count }, (_, i) => at(i + 1, (i + 1) / 3));
  const s = settings();
  const base = planRoute(s, parcels);
  const plan = repricePlan(s, base, base.legs.map((l): LegActual => ({ ok: true, minutes: 5, km: 1, endGapMeters: l.to === roadEndId ? 400 : 3, path: [ORIGIN, ORIGIN] })));
  return { calc: 1, settings: s, parcels, plan, days: null, dayIndex: 0, memory: initialMemory(plan) };
}
const answered = (r: CheckingResult) => applyAnswers(r, r.calc, pendingRequests(r).map((request) => ({ request, actual: { ok: true, minutes: 6, km: 1 } as LegActual })));
const sizes = (r: CheckingResult) => (r.days ?? [r.plan]).map((p) => p.orderIds.length);
const visitsOnce = (r: CheckingResult) => expect((r.days ?? [r.plan]).flatMap((p) => p.orderIds).sort()).toEqual(r.parcels.map((p) => p.id).sort());

describe("stepResult — 앞 · 뒤 순서로", () => {
  const split = answered(splitResult(make(22)));
  const id = split.days![1].orderIds[1];

  it("보고 있지 않은 날의 필지도 그날 안에서 옮긴다", () => {
    const moved = stepResult(split, id, 1);
    expect(moved.days![1].orderIds[2]).toBe(id);
    expect(moved.days![0]).toBe(split.days![0]);
    expect(moved.undo?.message).toBe("2일차 2번을 3번 자리로 옮겼어요");
    visitsOnce(moved);
  });
  it("맨 앞에서 앞으로, 맨 뒤에서 뒤로는 그대로다", () => {
    expect(stepResult(split, split.days![1].orderIds[0], -1)).toBe(split);
    expect(stepResult(split, split.days![1].orderIds[3], 1)).toBe(split);
  });
});

describe("moveDayResult — 다른 날로 옮기기", () => {
  const split = answered(splitResult(make(22)));

  it("보내는 날에서 빼고 받는 날의 가장 가까운 자리에 넣는다. 모든 필지는 정확히 한 번씩이다", () => {
    const id = split.days![0].orderIds[3];
    const index = cheapestInsert(split.settings, split.parcels, split.days![1].orderIds, id);
    const moved = moveDayResult(split, id, 1);
    expect(sizes(moved)).toEqual([17, 5]);
    expect(moved.days![1].orderIds[index]).toBe(id);
    expect(moved.undo?.message).toBe(`1일차 4번을 2일차 ${index + 1}번 자리로 옮겼어요`);
    expect(pendingLegCount(moved)).toBeGreaterThan(0);
    expect(undoResult(moved).days).toEqual(split.days);
    visitsOnce(moved);
  });

  it("받는 날이 18곳 이상이 되면 알리고 옮긴다", () => {
    const moved = moveDayResult(split, split.days![1].orderIds[0], 0);
    expect(sizes(moved)).toEqual([19, 3]);
    expect(moved.undo?.message).toContain("(1일차 19곳)");
  });

  it("한 날의 필지가 모두 없어지면 하루짜리 동선으로 합치고, 되돌리면 다시 두 날이 된다", () => {
    let r: CheckingResult = answered(splitResult(make(19)));
    const last = r.days![1].orderIds[0];
    r = moveDayResult(r, last, 0);
    expect(r.days).toBeNull();
    expect(r.dayIndex).toBe(0);
    expect(sizes(r)).toEqual([19]);
    expect(r.undo?.message).toContain("하루로 합쳤어요");
    visitsOnce(r);
    expect(sizes(undoResult(r))).toEqual([18, 1]);
  });

  it("도로 끝에서 걸어야 하는 필지는 날을 옮겨도 표시를 지킨다", () => {
    const first = answered(splitResult(make(22)));
    const target = first.days![0].orderIds[2];
    const walking = answered(splitResult(make(22, target)));
    expect(moveDayResult(walking, target, 1).days![1].legs.find((l) => l.to === target)?.roadEndWalk).toBe(true);
  });

  it("같은 날이나 없는 날로는 옮기지 않는다", () => {
    const id = split.days![0].orderIds[0];
    expect(moveDayResult(split, id, 0)).toBe(split);
    expect(moveDayResult(split, id, 5)).toBe(split);
    const whole = make(5);
    expect(moveDayResult(whole, whole.plan.orderIds[0], 1)).toBe(whole);
  });
});

describe("mergeResult — 하나로 합치기 (PR #20 리뷰)", () => {
  const split = answered(splitResult(make(22)));

  it("바꾸지 않았으면 나누기 전 동선 그대로다", () => {
    const merged = mergeResult(split);
    expect(merged.days).toBeNull();
    expect(merged.plan).toEqual(split.plan);
    expect(pendingRequests(merged)).toEqual([]);
  });

  it("바꾼 순서를 1일차 다음 2일차로 이어 붙인다. 모든 필지는 정확히 한 번씩이고 새 구간만 확인한다", () => {
    const changed = answered(moveDayResult(stepResult(split, split.days![0].orderIds[0], 1), split.days![0].orderIds[5], 1));
    const order = changed.days!.flatMap((d) => d.orderIds);
    const merged = mergeResult({ ...changed, dayIndex: 1 });
    expect(merged.plan.orderIds).toEqual(order);
    expect(merged.plan.manual).toBe(true);
    expect(merged.dayIndex).toBe(0);
    expect(merged.undo).toBeNull();
    expect(pendingLegCount(merged)).toBeGreaterThan(0);
    expect(pendingLegCount(merged)).toBeLessThanOrEqual(3);
    visitsOnce(merged);
  });
});
