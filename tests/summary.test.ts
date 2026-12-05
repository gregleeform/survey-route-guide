import { describe, expect, it } from "vitest";
import { planChecks, planEndMinutes, planKm, summarizePlans } from "@/lib/core/summary";
import type { RoutePlan } from "@/lib/core/route";
import type { Leg } from "@/lib/core/types";

const leg = (over: Partial<Leg> = {}): Leg => ({ from: "origin", to: "p1", distanceKm: 1, minutes: 10, estimated: false, walkFallback: false, roadEndWalk: false, ...over });

const plan = (over: Partial<RoutePlan> = {}): RoutePlan => ({
  orderIds: ["p1", "p2"],
  legs: [leg({ distanceKm: 1.2 }), leg({ from: "p1", to: "p2", distanceKm: 2.3 }), leg({ from: "p2", to: "origin", distanceKm: 3.1 })],
  arrivalMinutes: [550, 570],
  returnMinutes: 590,
  departMinutes: 540,
  travelMinutes: 30,
  inspectMinutes: 20,
  totalMinutes: 50,
  estimated: false,
  estimatedLegCount: 0,
  exact: true,
  ...over,
});

describe("planKm · planEndMinutes", () => {
  it("구간 거리를 더해 소수 한 자리로 돌려준다", () => {
    expect(planKm(plan())).toBe(6.6);
  });

  it("복귀하면 돌아오는 시각, 아니면 마지막 필지 조사가 끝나는 시각이다", () => {
    expect(planEndMinutes(plan(), 10)).toBe(590);
    expect(planEndMinutes(plan({ returnMinutes: undefined }), 10)).toBe(580);
    expect(planEndMinutes(plan({ orderIds: [], legs: [], arrivalMinutes: [], returnMinutes: undefined }), 10)).toBe(540);
  });
});

describe("summarizePlans — 결과 요약 (날짜별 계획을 합친다)", () => {
  it("하루면 그 계획의 값 그대로다", () => {
    expect(summarizePlans([plan()])).toEqual({ parcels: 2, totalMinutes: 50, travelMinutes: 30, inspectMinutes: 20, km: 6.6, estimatedLegs: 0 });
  });

  it("여러 날이면 필지 · 시간 · 거리 · 추정값 구간 수를 더한다", () => {
    expect(summarizePlans([plan(), plan({ estimatedLegCount: 2 })])).toEqual({ parcels: 4, totalMinutes: 100, travelMinutes: 60, inspectMinutes: 40, km: 13.2, estimatedLegs: 2 });
  });
});

describe("planChecks — 확인할 것", () => {
  it("문제가 없으면 비어 있다", () => {
    expect(planChecks([plan()])).toEqual([]);
  });

  it("추정값 구간은 도착하는 방문 번호로, 돌아오는 구간은 번호 없이 알려 준다", () => {
    const p = plan({ legs: [leg(), leg({ estimated: true }), leg({ estimated: true })] });
    expect(planChecks([p])).toEqual([
      { kind: "estimated", day: 0, order: 2 },
      { kind: "estimated", day: 0, order: null },
    ]);
  });

  it("도로 끝에서 걸어야 하는 필지는 거리와 함께, 날마다 번호를 1부터 센다", () => {
    const p = plan({ legs: [leg({ roadEndWalk: true, roadEndMeters: 120 }), leg(), leg()] });
    expect(planChecks([plan(), p])).toEqual([{ kind: "roadEnd", day: 1, order: 1, meters: 120 }]);
  });
});
