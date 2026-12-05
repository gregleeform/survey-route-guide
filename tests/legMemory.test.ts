// 플랜 04-5-1: 길찾기를 기다리지 않고 계속 바꾸기 — 구간 결과를 "어느 필지 → 어느 필지" 쌍으로 기억한다

import { describe, expect, it } from "vitest";
import { applyAnswers, initialMemory, pendingLegCount, pendingRequests, reorderResult, splitResult, type CheckingResult, type LegRequest } from "@/lib/core/legMemory";
import { planRoute, repricePlan, type LegActual } from "@/lib/core/route";
import { planChecks } from "@/lib/core/summary";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";

const ORIGIN = { lat: 35.18, lng: 129.07 };
const parcel = (n: number): Parcel => ({ id: `p-${n}`, address: `주소${n}`, rowNumbers: [n], coord: { lat: ORIGIN.lat + n * 0.01, lng: ORIGIN.lng }, needsCheck: false });
const list = (n: number) => Array.from({ length: n }, (_, i) => parcel(i + 1));
const settings: RouteSettings = { origin: { address: "출발", coord: ORIGIN }, date: "2026-12-05", departTime: "09:00", endMode: "return", mode: "car", inspectMinutes: 10 };
const ok = (r: LegRequest, over: Partial<Extract<LegActual, { ok: true }>> = {}): LegActual => ({ ok: true, minutes: 7, km: 2, endGapMeters: 5, path: [...r.points], ...over });

/** 모든 구간을 길찾기로 받은 결과 (고칠 함수 over로 한 구간만 다르게 만들 수 있다) */
function make(count = 6, answer: (i: number, to: string) => LegActual = () => ({ ok: true, minutes: 5, km: 1, endGapMeters: 3 }), roadEnds = new Map<string, Coord>(), calc = 1): CheckingResult {
  const parcels = list(count);
  const base = planRoute(settings, parcels);
  const plan = repricePlan(settings, base, base.legs.map((l, i) => answer(i, l.to)));
  return { calc, settings, parcels, plan, days: null, dayIndex: 0, memory: initialMemory(plan, roadEnds) };
}
const answerAll = (r: CheckingResult, requests: LegRequest[], calc = r.calc) => applyAnswers(r, calc, requests.map((request) => ({ request, actual: ok(request) })));
const visitsOnce = (r: CheckingResult) => expect([...r.plan.orderIds].sort()).toEqual(r.parcels.map((p) => p.id).sort());

describe("순서를 바꾸면 새 구간만 확인 중이 된다", () => {
  const before = make();
  const after = reorderResult(before, 1, 2);

  it("새로 생긴 구간은 확인 중이고, 물을 목록에 그 쌍만 있다", () => {
    const fresh = after.plan.legs.filter((l) => l.pending);
    expect(fresh).toHaveLength(3);
    expect(pendingLegCount(after)).toBe(3);
    expect(pendingRequests(after).map((r) => r.key).sort()).toEqual(fresh.map((l) => `${l.from}>${l.to}`).sort());
    visitsOnce(after);
  });

  it("확인 중인 구간은 아직 추정값 구간 수와 확인할 것에 넣지 않는다", () => {
    expect(after.plan.estimatedLegCount).toBe(0);
    expect(planChecks([after.plan])).toEqual([]);
  });
});

describe("연달아 바꾸기", () => {
  it("두 번 바꾸고 결과가 거꾸로 와도 추정값 · 확인 중 구간이 남지 않는다", () => {
    const first = reorderResult(make(), 0, 1);
    const firstAsked = pendingRequests(first);
    const second = reorderResult(first, 3, 4);
    const secondAsked = pendingRequests(second).filter((r) => !firstAsked.some((f) => f.key === r.key));
    const done = answerAll(answerAll(second, secondAsked), firstAsked);
    expect(done.plan.orderIds).toEqual(second.plan.orderIds);
    expect(done.plan.legs.filter((l) => l.estimated || l.pending)).toEqual([]);
    expect(pendingRequests(done)).toEqual([]);
    visitsOnce(done);
  });

  it("지나간 순서의 구간은 기억만 해 두고, 그 순서로 돌아가면 묻지 않는다", () => {
    const first = reorderResult(make(), 0, 1);
    const asked = pendingRequests(first);
    const back = reorderResult(first, 1, 0);
    expect(pendingRequests(back)).toEqual([]); // 처음 순서의 구간은 모두 아는 쌍
    const done = answerAll(back, asked);
    expect(done.plan.orderIds).toEqual(back.plan.orderIds);
    expect(pendingRequests(reorderResult(done, 0, 1))).toEqual([]);
  });
});

describe("길찾기에 실패한 구간", () => {
  const swapped = reorderResult(make(), 0, 1);
  const asked = pendingRequests(swapped);
  const failed = applyAnswers(swapped, swapped.calc, asked.map((request) => ({ request, actual: { ok: false } as LegActual })));

  it("추정값으로 남고 스스로 다시 묻지 않는다", () => {
    expect(failed.plan.estimatedLegCount).toBe(asked.length);
    expect(pendingLegCount(failed)).toBe(0);
    expect(pendingRequests(failed)).toEqual([]);
  });

  it("처음 계산에서 실패한 구간도 다시 묻지 않는다", () => {
    const r = make(4, (i) => (i === 1 ? { ok: false } : { ok: true, minutes: 5, km: 1 }));
    expect(pendingRequests(r)).toEqual([]);
    expect(r.plan.legs[1].pending).toBeUndefined();
  });

  it("그 쌍이 사라졌다가 다시 생기면 한 번 더 묻는다", () => {
    const again = reorderResult(reorderResult(failed, 1, 0), 0, 1);
    expect(pendingRequests(again).map((r) => r.key).sort()).toEqual(asked.map((r) => r.key).sort());
  });
});

describe("도로 끝에서 걸어야 하는 필지", () => {
  const roadEnd = { lat: ORIGIN.lat + 0.025, lng: ORIGIN.lng + 0.002 };
  const target = "p-3";

  it("연달아 바꿔 앞 계획의 구간이 확인 중이어도 도로 끝 좌표로 묻는다", () => {
    const r = make(6, (_, to) => ({ ok: true, minutes: 5, km: 1, endGapMeters: to === target ? 400 : 3, path: [ORIGIN, to === target ? roadEnd : ORIGIN] }));
    const at = r.plan.orderIds.indexOf(target);
    const once = reorderResult(r, at, at === 0 ? 3 : 0);
    const twice = reorderResult(once, once.plan.orderIds.indexOf(target), 2 === once.plan.orderIds.indexOf(target) ? 4 : 2);
    const toTarget = pendingRequests(twice).filter((q) => q.leg.to === target);
    const fromTarget = pendingRequests(twice).filter((q) => q.leg.from === target);
    expect(toTarget.length + fromTarget.length).toBeGreaterThan(0);
    toTarget.forEach((q) => expect(q.points[1]).toEqual(roadEnd));
    fromTarget.forEach((q) => expect(q.points[0]).toEqual(roadEnd));
    twice.plan.legs.filter((l) => l.to === target).forEach((l) => expect(l.roadEndWalk).toBe(true));
  });

  it("시간표 단계에서 알아낸 도로 끝은 처음 길찾기가 실패해도 쓴다", () => {
    const r = make(6, () => ({ ok: false }), new Map([[target, roadEnd]]));
    const at = r.plan.orderIds.indexOf(target);
    const moved = reorderResult(r, at, at === 0 ? 3 : 0);
    pendingRequests(moved).filter((q) => q.leg.to === target).forEach((q) => expect(q.points[1]).toEqual(roadEnd));
    expect(pendingRequests(moved).some((q) => q.leg.to === target)).toBe(true);
  });
});

describe("다시 계산한 뒤 늦게 온 이전 계산의 응답", () => {
  it("계획에도 기억에도 들어가지 않는다", () => {
    const old = reorderResult(make(), 0, 1);
    const asked = pendingRequests(old);
    const fresh = reorderResult(make(6, undefined, new Map(), 2), 0, 1);
    const after = answerAll(fresh, asked, old.calc);
    expect(after).toBe(fresh);
    expect(pendingRequests(after).length).toBe(asked.length);
  });
});

describe("여러 날로 나누기", () => {
  it("끊는 자리의 새 구간이 확인 중이 되고, 답을 받으면 모두 채워지며, 필지는 정확히 한 번씩이다", () => {
    const split = splitResult(make(20));
    expect(split.days).toHaveLength(2);
    expect(pendingLegCount(split)).toBeGreaterThan(0);
    const done = answerAll(split, pendingRequests(split));
    expect(pendingLegCount(done)).toBe(0);
    expect(done.days!.flatMap((d) => d.orderIds).sort()).toEqual(done.parcels.map((p) => p.id).sort());
  });

  it("나눈 상태에서는 보고 있는 일차 안에서만 순서가 바뀐다", () => {
    const split = answerAll(splitResult(make(20)), pendingRequests(splitResult(make(20))));
    const moved = reorderResult({ ...split, dayIndex: 1 }, 0, 1);
    expect(moved.days![0]).toBe(split.days![0]);
    expect(moved.days![1].orderIds).not.toEqual(split.days![1].orderIds);
  });
});
