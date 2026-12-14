// 플랜 19: 높은 곳 먼저 — 걸어서 오르는 구간에 시간을 더해 순서를 정한다 (DESIGN 3.3)

import { describe, expect, it } from "vitest";
import { buildExportContent } from "@/lib/core/exportRows";
import { assembleOtherResult, type CompareResult } from "@/lib/core/modeCompare";
import { initialMemory } from "@/lib/core/legMemory";
import { compareOrders } from "@/lib/core/orderCompare";
import { highFirstNotice, planRoute, reorderPlan, repricePlan, splitPlanByDay } from "@/lib/core/route";
import { validateSettings } from "@/lib/core/settings";
import { CLIMB_MIN_M, climbPenalty, climbTotals, heightKey, legClimbs } from "@/lib/core/terrain";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";

const origin = { lat: 35.1, lng: 129.0 };
/** 출발지에서 북쪽으로 i × 약 111m */
const at = (i: number): Coord => ({ lat: 35.1 + i * 0.001, lng: 129.0 });
const parcel = (id: string, i: number): Parcel => ({ id, address: `확인용 ${id}`, rowNumbers: [1], coord: at(i), needsCheck: false });
const settings = (mode: RouteSettings["mode"], extra: Partial<RouteSettings> = {}): RouteSettings => ({
  origin: { address: "출발", coord: origin },
  date: "2027-03-15",
  departTime: "09:00",
  endMode: "lastParcel",
  mode,
  inspectMinutes: 10,
  highFirst: true,
  ...extra,
});
const heights = (list: [Coord, number][]) => new Map(list.map(([c, h]) => [heightKey(c), h]));

// 출발지(높이 100m, 버스에서 내린 곳)에서 남쪽 아래 필지(0m)가 북쪽 위 필지(100m)보다 조금 가깝다
const low: Parcel = { id: "low", address: "아래", rowNumbers: [1], coord: at(-2), needsCheck: false };
const high: Parcel = { id: "high", address: "위", rowNumbers: [2], coord: at(3), needsCheck: false };
const two = [low, high];
const H = heights([[origin, 100], [at(-2), 0], [at(3), 100]]);

// 14곳이 한 줄로 늘어서 있고 높이가 번갈아 0m · 200m (근사 계산)
const zigzag = Array.from({ length: 14 }, (_, i) => parcel(`p${i}`, i + 1));
const Z = heights([[origin, 0], ...zigzag.map((p, i): [Coord, number] => [p.coord!, i % 2 ? 200 : 0])]);

describe("climbPenalty — 순서를 정할 때만 더하는 시간", () => {
  const points = [origin, at(-2), at(3)];

  it("도보: 오르막 10m마다 1분. 내리막은 빼 주지 않는다", () => {
    expect(climbPenalty(points, "walk", H)).toEqual([
      [0, 0, 0],
      [10, 0, 10],
      [0, 0, 0],
    ]);
  });

  it(`${CLIMB_MIN_M}m 미만의 오르막은 더하지 않는다`, () => {
    expect(climbPenalty([origin, at(1)], "walk", heights([[origin, 0], [at(1), 9]]))).toEqual([[0, 0], [0, 0]]);
    expect(climbPenalty([origin, at(1)], "walk", heights([[origin, 0], [at(1), 10]]))).toEqual([[0, 1], [0, 0]]);
  });

  it("대중교통: 직선거리 700m 이하인 구간만 걷는다고 어림한다", () => {
    const far = [origin, at(6), at(7)]; // 667m · 778m
    const h = heights([[origin, 0], [at(6), 50], [at(7), 100]]);
    const m = climbPenalty(far, "transit", h)!;
    expect(m[0][1]).toBe(5);
    expect(m[0][2]).toBe(0);
    expect(m[1][2]).toBe(5);
  });

  it("자차이거나 해발이 한 곳이라도 없으면 만들지 않는다", () => {
    expect(climbPenalty(points, "car", H)).toBeNull();
    expect(climbPenalty(points, "walk", heights([[origin, 100], [at(-2), 0]]))).toBeNull();
  });
});

describe("planRoute — 높은 곳 먼저", () => {
  it("높이만 다른 필지는 높은 곳부터 가고, 더 걸리는 시간을 알려 준다", () => {
    expect(planRoute(settings("walk", { highFirst: false }), two, undefined, H).orderIds).toEqual(["low", "high"]);
    const plan = planRoute(settings("walk"), two, undefined, H);
    expect(plan.orderIds).toEqual(["high", "low"]);
    expect(plan.highFirst?.extraMinutes).toBeGreaterThan(0);
  });

  it("구간 시간에는 오르막 시간을 더하지 않는다", () => {
    const plan = planRoute(settings("walk"), two, undefined, H);
    const same = reorderPlan(settings("walk"), planRoute(settings("walk", { highFirst: false }), two), two, ["high", "low"]).plan;
    expect(plan.legs.map((l) => l.minutes)).toEqual(same.legs.map((l) => l.minutes));
  });

  it("해발이 없거나 일부만 있으면 지금 순서와 같고, 옵션 없이 만들었다고 남긴다", () => {
    for (const h of [undefined, heights([[origin, 100], [at(-2), 0]])]) {
      const plan = planRoute(settings("walk"), two, undefined, h);
      expect(plan.orderIds).toEqual(["low", "high"]);
      expect(plan.highFirst).toEqual({ skipped: true });
      expect(highFirstNotice(plan, null)).toEqual({ skipped: true });
    }
  });

  it("자차는 옵션이 켜져 있어도 쓰지 않는다", () => {
    const plan = planRoute(settings("car"), two, undefined, H);
    expect(plan.orderIds).toEqual(["low", "high"]);
    expect(plan.highFirst).toBeUndefined();
  });

  it("13곳 이상(근사)에서도 걸어 오르는 높이가 최단 순서보다 줄어든다", () => {
    const up = (s: RouteSettings) => climbTotals(legClimbs(s, planRoute(s, zigzag, undefined, Z), zigzag, Z)).up;
    const [off, on] = [up(settings("walk", { highFirst: false })), up(settings("walk"))];
    expect(off).toBe(1400); // 한 줄로 가면 200m를 7번 오른다
    expect(on).toBe(200); // 낮은 곳을 모두 돈 뒤 한 번 올라간다
  });

  it("길찾기 값을 넣어도 알림은 남고, 순서를 직접 바꾸면 없어진다", () => {
    const s = settings("walk");
    const plan = planRoute(s, two, undefined, H);
    const priced = repricePlan(s, plan, plan.legs.map(() => ({ ok: true as const, minutes: 9, km: 0.6 })));
    expect(priced.highFirst).toEqual(plan.highFirst);
    expect(reorderPlan(s, priced, two, ["low", "high"]).plan.highFirst).toBeUndefined();
  });
});

describe("highFirstNotice — 결과에 알릴 '○분 더'", () => {
  const s = settings("walk");
  const plan = planRoute(s, zigzag, undefined, Z);

  it("옵션 없이 만든 결과에는 없다", () => {
    const off = planRoute(settings("walk", { highFirst: false }), zigzag);
    expect(highFirstNotice(off, null)).toBeNull();
  });

  it("여러 날로 나눠도 전체 순서의 값을 그대로 알린다", () => {
    const days = splitPlanByDay(s, plan, zigzag, 7).map((d) => d.plan);
    expect(days.every((d) => d.highFirst && d.highFirst.extraMinutes === undefined)).toBe(true);
    expect(highFirstNotice(plan, days)).toEqual({ extraMinutes: plan.highFirst!.extraMinutes });
  });

  it("날마다 새로 계산한 결과(비교)는 날마다의 값을 더한다", () => {
    const a = { ...plan, highFirst: { extraMinutes: 3 } };
    const b = { ...plan, highFirst: { extraMinutes: 4 } };
    expect(highFirstNotice(planRoute(s, zigzag), [a, b])).toEqual({ extraMinutes: 7 });
  });

  it("어느 날이라도 순서를 직접 바꿨으면 알리지 않는다", () => {
    const days = splitPlanByDay(s, plan, zigzag, 7).map((d) => d.plan);
    const moved = reorderPlan(s, days[0], zigzag, [...days[0].orderIds].reverse()).plan;
    expect(highFirstNotice(plan, [moved, days[1]])).toBeNull();
  });
});

describe("이동 수단 비교", () => {
  it("나눈 동선을 다른 수단으로 계산해도, 합치기용 바탕 계획에는 '높은 곳 먼저' 표시가 붙지 않는다", () => {
    const car = settings("car");
    const base = planRoute(car, zigzag);
    const current: CompareResult = { calc: 1, settings: car, plan: base, days: splitPlanByDay(car, base, zigzag, 7).map((d) => d.plan), dayIndex: 0, parcels: zigzag, memory: initialMemory(base), excluded: [], notice: "", hiddenDays: [] };
    const day = planRoute(settings("walk"), zigzag.slice(0, 7), undefined, Z);
    const out = assembleOtherResult(current, "walk", [{ plan: day, roadEnds: new Map() }, { plan: day, roadEnds: new Map() }], "", 2);
    expect(out.plan.highFirst).toBeUndefined();
    expect(out.days?.[0].highFirst).toEqual(day.highFirst);
  });
});

describe("설정과 엑셀 안내", () => {
  const draft = { originAddress: "출발", originCoord: origin, date: "2027-03-15", departTime: "09:00", endMode: "return", mode: "walk", inspectMinutes: "10" } as const;

  it("체크하면 설정에 담는다. 수단 비교에서 쓰도록 자차여도 값은 남긴다", () => {
    for (const mode of ["walk", "car"] as const) {
      const r = validateSettings({ ...draft, mode, highFirst: true }, "2027-03-15");
      expect(r.ok && r.settings.highFirst).toBe(true);
    }
    const off = validateSettings({ ...draft }, "2027-03-15");
    expect(off.ok && off.settings.highFirst).toBeFalsy();
  });

  it("엑셀에 높은 곳 먼저로 정한 순서라고 적고, '최단에 가까운'이라고는 적지 않는다", () => {
    const s = settings("walk");
    const notes = buildExportContent(s, planRoute(s, zigzag, undefined, Z), zigzag, {}, []).notes.join("\n");
    expect(notes).toContain("높은 곳 먼저");
    expect(notes).not.toContain("최단에 가까운");
  });
});

describe("compareOrders — 그래프에 겹쳐 비교할 두 순서 (19-3)", () => {
  const s = settings("walk");
  const plan = planRoute(s, two, undefined, H);

  it("두 순서의 걸어 오르는 높이와 직선거리 어림 시간, 점선의 높이를 준다", () => {
    const c = compareOrders(s, plan, two, H)!;
    expect(c.high.up).toBe(0); // 위(100m)부터 가서 내려온다
    expect(c.plain.up).toBe(100);
    expect(c.high.minutes - c.plain.minutes).toBe(plan.highFirst!.extraMinutes);
    expect(c.plainHeights).toEqual([100, 0, 100]); // 출발 → 아래 → 위
  });

  it("출발지로 돌아오는 동선은 점선도 출발지에서 끝난다", () => {
    const back = settings("walk", { endMode: "return" });
    const c = compareOrders(back, planRoute(back, zigzag, undefined, Z), zigzag, Z)!;
    expect(c.plainHeights).toHaveLength(zigzag.length + 2);
    expect(c.plainHeights?.at(-1)).toBe(0);
  });

  it("오르막을 따지지 않아도 같은 순서면 점선은 없다", () => {
    const flat = heights([[origin, 0], [at(-2), 0], [at(3), 0]]);
    const same = planRoute(s, two, undefined, flat);
    expect(compareOrders(s, same, two, flat)?.plainHeights).toBeNull();
  });

  it("옵션을 안 켰거나, 순서를 직접 바꿨거나, 여러 날로 끊은 하루이거나, 해발이 없으면 없다", () => {
    const off = settings("walk", { highFirst: false });
    expect(compareOrders(off, planRoute(off, two, undefined, H), two, H)).toBeNull();
    expect(compareOrders(s, reorderPlan(s, plan, two, ["low", "high"]).plan, two, H)).toBeNull();
    const day = splitPlanByDay(s, planRoute(s, zigzag, undefined, Z), zigzag, 7)[0].plan;
    expect(compareOrders(s, day, zigzag, Z)).toBeNull();
    expect(compareOrders(s, plan, two, new Map())).toBeNull();
  });
});
