// 플랜 04-4: 왼쪽 패널의 요약 숫자가 결과표(날마다의 순서표 · 엑셀) 합계와 같은지

import { describe, expect, it } from "vitest";
import { buildExportContent } from "@/lib/core/exportRows";
import { formatClock, formatDuration, planRoute, repricePlan, splitPlanByDay, type LegActual, type RoutePlan } from "@/lib/core/route";
import { planEndMinutes, planKm, summarizePlans } from "@/lib/core/summary";
import type { Parcel, RouteSettings } from "@/lib/core/types";

const ORIGIN = { lat: 35.18, lng: 129.07 };
const parcels: Parcel[] = Array.from({ length: 23 }, (_, i) => ({
  id: `p-${i + 1}`,
  address: `주소${i + 1}`,
  rowNumbers: [i + 1],
  coord: { lat: ORIGIN.lat + (i + 1) * 0.004, lng: ORIGIN.lng + (i % 3) * 0.004 },
  needsCheck: false,
}));

describe.each(["return", "lastParcel"] as const)("요약 = 결과표 합계 (끝내는 곳: %s)", (endMode) => {
  const settings: RouteSettings = { origin: { address: "출발", coord: ORIGIN }, date: "2026-12-05", departTime: "09:00", endMode, mode: "car", inspectMinutes: 10 };
  // 구간마다 값이 다르고(소수 거리), 한 구간은 추정값으로 남긴다
  const price = (plan: RoutePlan) => repricePlan(settings, plan, plan.legs.map((_, i): LegActual => (i === 3 ? { ok: false } : { ok: true, minutes: 3 + (i % 7), km: 0.7 + (i % 5) * 0.3 })));
  const whole = price(planRoute(settings, parcels));
  const days = splitPlanByDay(settings, whole, parcels).map((d) => d.plan);

  /** 결과표의 줄에서 읽은 합계 */
  const table = (plan: RoutePlan) => {
    const content = buildExportContent(settings, plan, parcels);
    const column = (name: string) => content.rows.reduce((sum, row) => sum + (Number(row[content.header.indexOf(name)]) || 0), 0);
    const item = (name: string) => content.summary.find(([key]) => key === name)?.[1];
    return {
      km: column("다음까지 거리(km)"),
      minutes: column("다음까지 시간(분)"),
      parcels: item("방문할 필지 수"),
      total: item("총 소요 시간"),
      end: item(endMode === "return" ? "출발지 복귀 예정" : "조사 끝 예정"),
    };
  };

  it.each([["나누지 않은 동선", [whole]], ["두 날로 나눈 동선", days]])("%s: 날마다의 요약이 그날의 표와 같다", (_, plans) => {
    for (const plan of plans) {
      const t = table(plan);
      expect(planKm(plan)).toBeCloseTo(t.km, 1);
      expect(plan.travelMinutes).toBe(t.minutes);
      expect(plan.orderIds.length).toBe(t.parcels);
      expect(formatDuration(plan.totalMinutes)).toBe(t.total);
      expect(formatClock(planEndMinutes(plan, settings.inspectMinutes))).toBe(t.end);
      expect(planEndMinutes(plan, settings.inspectMinutes) - plan.departMinutes).toBe(plan.totalMinutes);
    }
  });

  it("여러 날의 합계가 날마다의 표를 더한 것과 같다", () => {
    expect(days).toHaveLength(2);
    const tables = days.map(table);
    const sum = summarizePlans(days);
    expect(sum.parcels).toBe(parcels.length);
    expect(sum.km).toBeCloseTo(tables.reduce((s, t) => s + t.km, 0), 1);
    expect(sum.travelMinutes).toBe(tables.reduce((s, t) => s + t.minutes, 0));
    expect(sum.totalMinutes).toBe(sum.travelMinutes + sum.inspectMinutes);
  });
});
