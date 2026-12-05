// 플랜 04-5-3: 방금 바꾼 순서 되돌리기 — 바로 앞 한 번, 기억한 구간을 써서 다시 묻지 않는다

import { describe, expect, it } from "vitest";
import { applyAnswers, initialMemory, pendingLegCount, pendingRequests, reorderResult, splitResult, swapResult, undoResult, type CheckingResult } from "@/lib/core/legMemory";
import { planRoute, repricePlan, type LegActual } from "@/lib/core/route";
import type { Parcel, RouteSettings } from "@/lib/core/types";

const ORIGIN = { lat: 35.18, lng: 129.07 };
const parcel = (n: number): Parcel => ({ id: `p-${n}`, address: `주소${n}`, rowNumbers: [n], coord: { lat: ORIGIN.lat + n * 0.004, lng: ORIGIN.lng + (n % 3) * 0.004 }, needsCheck: false });
const settings: RouteSettings = { origin: { address: "출발", coord: ORIGIN }, date: "2026-12-06", departTime: "09:00", endMode: "return", mode: "car", inspectMinutes: 10 };
function make(count: number): CheckingResult {
  const parcels = Array.from({ length: count }, (_, i) => parcel(i + 1));
  const base = planRoute(settings, parcels);
  const plan = repricePlan(settings, base, base.legs.map((): LegActual => ({ ok: true, minutes: 5, km: 1 })));
  return { calc: 1, settings, parcels, plan, days: null, dayIndex: 0, memory: initialMemory(plan) };
}
const answer = (r: CheckingResult, requests = pendingRequests(r)) => applyAnswers(r, r.calc, requests.map((request) => ({ request, actual: { ok: true, minutes: 9, km: 2 } as LegActual })));

describe("되돌리기", () => {
  const before = make(8);

  it("순서표에서 옮긴 것은 몇 번을 몇 번 자리로 옮겼는지 알리고, 되돌리면 바꾸기 전 계획과 같으며 물을 것이 없다", () => {
    const moved = answer(reorderResult(before, 1, 4));
    expect(moved.undo?.message).toBe("2번을 5번 자리로 옮겼어요");
    const back = undoResult(moved);
    expect(back.plan).toEqual(before.plan);
    expect(pendingRequests(back)).toEqual([]);
    expect(back.undo).toBeNull();
  });

  it("교환은 두 번호를 알리고, 확인이 끝나기 전에 되돌려도 물을 것이 없다", () => {
    const swapped = swapResult(before, before.plan.orderIds[1], before.plan.orderIds[2]);
    expect(swapped.undo?.message).toBe("2 ↔ 3 바꿨어요");
    const back = undoResult(swapped);
    expect(back.plan).toEqual(before.plan);
    expect(pendingLegCount(back)).toBe(0);
  });

  it("바로 앞 한 번만 되돌린다. 새로 바꾸면 알림이 그 바꾸기로 바뀐다", () => {
    const first = reorderResult(before, 0, 1);
    const second = reorderResult(first, 4, 5);
    expect(second.undo?.message).toBe("5번을 6번 자리로 옮겼어요");
    const back = undoResult(second);
    expect(back.plan.orderIds).toEqual(first.plan.orderIds);
    expect(undoResult(back)).toBe(back);
  });

  it("바꾸기 전에 확인 중이던 구간은 그 사이 받은 답으로 채워진다", () => {
    const first = reorderResult(before, 0, 1);
    const asked = pendingRequests(first);
    const back = undoResult(answer(reorderResult(first, 4, 5), asked));
    expect(back.plan.orderIds).toEqual(first.plan.orderIds);
    expect(pendingLegCount(back)).toBe(0);
  });

  it("바뀐 것이 없으면 앞의 알림을 그대로 둔다", () => {
    const moved = reorderResult(before, 0, 1);
    expect(reorderResult(moved, 3, 3)).toBe(moved);
  });

  it("다른 날 사이의 교환은 일차-순번으로 알리고 두 날을 함께 되돌린다", () => {
    const split = answer(splitResult(make(22)));
    expect(split.undo).toBeNull();
    const swapped = swapResult(split, split.days![0].orderIds[2], split.days![1].orderIds[0]);
    expect(swapped.undo?.message).toBe("1-3 ↔ 2-1 바꿨어요");
    expect(undoResult(swapped).days).toEqual(split.days);
  });

  it("나누면 앞의 되돌리기는 없어진다", () => {
    expect(splitResult(answer(reorderResult(make(22), 0, 1))).undo).toBeNull();
  });
});
