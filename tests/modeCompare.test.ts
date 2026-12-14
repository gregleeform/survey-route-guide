// 플랜 08-1: 이동 수단 비교 — 카드 값 · 막대 길이 · 쓸 길찾기 횟수 어림 · 같은 조건 · 수단 바꾸기 (순수 계산)

import { describe, expect, it } from "vitest";
import { initialMemory, mergeResult, moveDayResult, reorderResult, splitResult, swapResult, type CheckingResult } from "@/lib/core/legMemory";
import { assembleOtherResult, barPercents, cardSummary, dayGroups, estimateCalls, groupsKey, sameGroups, switchResult, type CompareResult } from "@/lib/core/modeCompare";
import { planRoute, repricePlan } from "@/lib/core/route";
import type { Parcel, RouteSettings } from "@/lib/core/types";

const ORIGIN = { lat: 35.18, lng: 129.07 };
const parcel = (n: number): Parcel => ({ id: `p-${n}`, address: `주소${n}`, rowNumbers: [n], coord: { lat: ORIGIN.lat + n * 0.01, lng: ORIGIN.lng + (n % 3) * 0.004 }, needsCheck: false });
const list = (n: number) => Array.from({ length: n }, (_, i) => parcel(i + 1));
const base: RouteSettings = { origin: { address: "출발", coord: ORIGIN }, date: "2026-12-07", departTime: "09:00", endMode: "return", mode: "car", inspectMinutes: 10 };

/** 모든 구간을 길찾기로 받은 지금 결과 */
function current(count = 6, settings: RouteSettings = base, minutes = 5): CompareResult {
  const parcels = list(count);
  const first = planRoute(settings, parcels);
  const plan = repricePlan(settings, first, first.legs.map(() => ({ ok: true as const, minutes, km: 1, endGapMeters: 3 })));
  return { calc: 1, settings, parcels, plan, days: null, dayIndex: 0, memory: initialMemory(plan), excluded: [], notice: "", hiddenDays: [] };
}
const plansOf = (r: CheckingResult) => r.days ?? [r.plan];

describe("dayGroups — 같은 조건: 날마다 같은 필지", () => {
  it("나누지 않았으면 필지 전체 한 묶음이다", () => {
    const r = current(5);
    expect(dayGroups(r).map((g) => g.length)).toEqual([5]);
  });

  it("나눴으면 날마다의 필지(그날의 방문 순서대로)다", () => {
    const r = splitResult(current(20));
    const groups = dayGroups(r);
    expect(groups.map((g) => g.length)).toEqual([18, 2]);
    expect(groups.map((g) => g.map((p) => p.id))).toEqual(r.days!.map((d) => d.orderIds));
  });
});

describe("groupsKey · sameGroups — 계산해 둔 결과가 지금 결과와 같은 필지 묶음인가", () => {
  it("같은 날 안에서 순서만 바꾸면 묶음은 그대로다", () => {
    const r = splitResult(current(20));
    expect(sameGroups(reorderResult(r, 0, 3), r)).toBe(true);
    expect(sameGroups(swapResult(r, r.days![0].orderIds[0], r.days![0].orderIds[4]), r)).toBe(true);
  });

  it("나누거나 합치면 묶음이 바뀐다", () => {
    const whole = current(20);
    const split = splitResult(whole);
    expect(sameGroups(whole, split)).toBe(false);
    expect(sameGroups(mergeResult(split), whole)).toBe(true);
  });

  it("다른 날로 옮기거나 날 사이에서 맞바꾸면 묶음이 바뀐다", () => {
    const r = splitResult(current(20));
    const id = r.days![0].orderIds[0];
    expect(sameGroups(moveDayResult(r, id, 1), r)).toBe(false);
    expect(sameGroups(swapResult(r, id, r.days![1].orderIds[0]), r)).toBe(false);
  });

  it("다른 수단으로 새로 짠 결과도 같은 묶음이다 (날마다 같은 필지)", () => {
    const cur = splitResult(current(20));
    const groups = dayGroups(cur);
    const other = assembleOtherResult(cur, "transit", groups.map((g) => ({ plan: planRoute({ ...cur.settings, mode: "transit" }, g), roadEnds: new Map() })), "", 2);
    expect(groupsKey(other)).toBe(groupsKey(cur));
  });
});

describe("estimateCalls — 누르기 전에 보이는 길찾기 횟수 어림", () => {
  it("대중교통은 구간 수다: 필지 수 + (복귀면 1)", () => {
    expect(estimateCalls("transit", [10], "return")).toBe(11);
    expect(estimateCalls("transit", [10], "lastParcel")).toBe(10);
  });

  it("나눈 동선은 날마다 더한다", () => {
    expect(estimateCalls("transit", [18, 2], "return")).toBe(19 + 3);
  });

  it("자차는 시간표(지점 수) + 구간 수다", () => {
    expect(estimateCalls("car", [10], "return")).toBe(11 + 11);
    expect(estimateCalls("car", [18, 2], "lastParcel")).toBe(19 + 18 + 3 + 2);
  });

  it("필지가 없으면 0이다", () => {
    expect(estimateCalls("transit", [], "return")).toBe(0);
    // 도보도 정해진 순서의 구간 수만 묻는다 (플랜 17)
    expect(estimateCalls("walk", [10], "return")).toBe(11);
    expect(estimateCalls("walk", [18, 2], "lastParcel")).toBe(20);
  });
});

describe("cardSummary — 카드에 보일 값", () => {
  it("총 소요 시간 · 끝나는 시각(날마다) · 이동 거리 · 추정값 구간 수", () => {
    const r = splitResult(current(20));
    const s = cardSummary(plansOf(r), r.settings);
    expect(s.days).toBe(2);
    expect(s.totalMinutes).toBe(plansOf(r).reduce((sum, p) => sum + p.totalMinutes, 0));
    expect(s.endMinutes).toHaveLength(2);
    expect(s.km).toBeGreaterThan(0);
    expect(s.estimatedLegs).toBe(plansOf(r).reduce((sum, p) => sum + p.estimatedLegCount, 0));
  });

  it("환승 횟수의 합과 도보 구간 수를 센다 (대중교통)", () => {
    const r = current(3, { ...base, mode: "transit" });
    const legs = r.plan.legs.map((l, i) => ({ ...l, transfers: i + 1, walkFallback: i === 0 }));
    const s = cardSummary([{ ...r.plan, legs }], r.settings);
    expect(s.transfers).toBe(legs.reduce((sum, l) => sum + (l.transfers ?? 0), 0));
    expect(s.walkLegs).toBe(1);
  });

  it("도로 끝에서 걸어야 하는 필지 수를 센다 (자차)", () => {
    const r = current(3);
    const legs = r.plan.legs.map((l, i) => ({ ...l, roadEndWalk: i === 1 }));
    expect(cardSummary([{ ...r.plan, legs }], r.settings).roadEndParcels).toBe(1);
  });
});

describe("barPercents — 가장 긴 것을 100%로", () => {
  it("계산한 수단끼리 비교하고, 계산하지 않은 수단(null)은 0이다", () => {
    expect(barPercents([305, 590, null])).toEqual([51.7, 100, 0]);
    expect(barPercents([305, null])).toEqual([100, 0]);
  });

  it("모두 0이거나 비어 있어도 깨지지 않는다", () => {
    expect(barPercents([0, null])).toEqual([0, 0]);
    expect(barPercents([])).toEqual([]);
  });
});

describe("assembleOtherResult — 다른 수단으로 새로 계산한 결과를 같은 조건으로 묶는다", () => {
  it("나누지 않았으면 설정만 그 수단으로 바뀌고 필지 · 출발지 · 조사 시간은 같다", () => {
    const cur = current(5);
    const transit = planRoute({ ...cur.settings, mode: "transit" }, cur.parcels);
    const next = assembleOtherResult(cur, "transit", [{ plan: transit, roadEnds: new Map() }], "", 9);
    expect(next.settings).toEqual({ ...cur.settings, mode: "transit" });
    expect(next.parcels).toBe(cur.parcels);
    expect(next.excluded).toBe(cur.excluded);
    expect(next.days).toBeNull();
    expect(next.plan).toBe(transit);
    expect(next.calc).toBe(9);
    expect(next.undo ?? null).toBeNull();
  });

  it("나눈 동선은 날마다 새로 정한 계획이 들어가고, 날마다 같은 필지다", () => {
    const cur = splitResult(current(20));
    const groups = dayGroups(cur);
    const dayPlans = groups.map((g) => ({ plan: planRoute({ ...cur.settings, mode: "transit" }, g), roadEnds: new Map() }));
    const next = assembleOtherResult(cur, "transit", dayPlans, "안내", 4);
    expect(next.days).toHaveLength(2);
    expect(next.days!.map((d) => [...d.orderIds].sort())).toEqual(cur.days!.map((d) => [...d.orderIds].sort()));
    expect(next.dayIndex).toBe(0);
    expect(next.hiddenDays).toEqual([]);
    expect(next.notice).toBe("안내");
    // 합치기가 되도록 바탕 계획도 필지 전체를 한 번씩 방문한다
    expect([...next.plan.orderIds].sort()).toEqual(cur.parcels.map((p) => p.id).sort());
  });

  it("구간 기억은 새로 만든다 (확인한 구간은 아는 구간, 추정값은 실패로)", () => {
    const cur = current(4);
    const plan = planRoute({ ...cur.settings, mode: "transit" }, cur.parcels); // 모두 추정값
    const next = assembleOtherResult(cur, "transit", [{ plan, roadEnds: new Map() }], "", 2);
    expect(next.memory.known.size).toBe(0);
    expect(next.memory.failed.size).toBe(plan.legs.length);
  });
});

describe("switchResult — [이 수단으로 보기]", () => {
  function twoCards() {
    const car = current(5);
    const transitPlan = planRoute({ ...car.settings, mode: "transit" }, car.parcels);
    const transit = assembleOtherResult(car, "transit", [{ plan: transitPlan, roadEnds: new Map() }], "", 2);
    return { car, transit };
  }

  it("계산해 둔 결과로 바꾸고, 바꾸기 전 결과는 그 수단의 카드로 남는다", () => {
    const { car, transit } = twoCards();
    const out = switchResult(car, { transit }, "transit", 7)!;
    expect(out.result.settings.mode).toBe("transit");
    expect(out.result.plan).toBe(transit.plan);
    expect(out.saved.car).toBeDefined();
    expect(out.saved.car!.plan).toBe(car.plan);
    expect(out.saved.transit).toBeUndefined();
  });

  it("손으로 바꾼 순서도 카드에 그대로 남아 돌아갈 수 있다", () => {
    const { car, transit } = twoCards();
    const reordered = { ...car, plan: { ...car.plan, orderIds: [...car.plan.orderIds].reverse(), manual: true } };
    const away = switchResult(reordered, { transit }, "transit", 7)!;
    const back = switchResult(away.result, away.saved, "car", 8)!;
    expect(back.result.plan.orderIds).toEqual([...car.plan.orderIds].reverse());
    expect(back.result.plan.manual).toBe(true);
  });

  it("조사 기록 · 필지는 그대로이고, 되돌리기 알림과 구간 기억은 버리고 계산 번호는 새로 매긴다", () => {
    const { car, transit } = twoCards();
    const withUndo = { ...car, undo: { message: "바꿨어요", plan: car.plan, days: null } };
    const out = switchResult(withUndo, { transit }, "transit", 11)!;
    expect(out.result.undo ?? null).toBeNull();
    expect(out.result.calc).toBe(11);
    expect(out.result.parcels).toBe(car.parcels);
    expect(out.saved.car!.undo ?? null).toBeNull();
    expect(out.result.memory).not.toBe(transit.memory);
  });

  it("나눈 동선은 바꾸고 나서도 날마다 나뉜 채이고 보는 날은 1일차다", () => {
    const car = splitResult(current(20));
    const groups = dayGroups(car);
    const transit = assembleOtherResult(car, "transit", groups.map((g) => ({ plan: planRoute({ ...car.settings, mode: "transit" }, g), roadEnds: new Map() })), "", 2);
    const out = switchResult({ ...car, dayIndex: 1, hiddenDays: [0] }, { transit }, "transit", 3)!;
    expect(out.result.days).toHaveLength(2);
    expect(out.result.dayIndex).toBe(0);
    expect(out.result.hiddenDays).toEqual([]);
    expect(out.saved.car!.dayIndex).toBe(1);
  });

  it("계산해 둔 뒤 필지 묶음이 바뀌었으면 그 결과로 바꾸지 않는다", () => {
    const { car, transit } = twoCards(); // 하루짜리 대중교통 결과
    const twenty = current(20);
    const transit20 = assembleOtherResult(twenty, "transit", [{ plan: planRoute({ ...twenty.settings, mode: "transit" }, twenty.parcels), roadEnds: new Map() }], "", 2);
    expect(switchResult(splitResult(twenty), { transit: transit20 }, "transit", 3)).toBeNull();
    expect(switchResult(twenty, { transit: transit20 }, "transit", 3)).not.toBeNull();
    expect(switchResult(car, { transit }, "transit", 3)).not.toBeNull();
  });

  it("계산해 둔 결과가 없으면 바꾸지 않는다", () => {
    expect(switchResult(current(3), {}, "transit", 2)).toBeNull();
  });
});
