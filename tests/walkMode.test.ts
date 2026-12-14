// 플랜 17: 도보 결과에만 있는 것 — '걷기엔 멀어요'(두 지점 직선 2km 초과)와 엑셀의 안내 (DESIGN 3.2)

import { describe, expect, it } from "vitest";
import { straightDistanceKm } from "@/lib/core/distance";
import { buildExportContent, exportFileName, legMarks } from "@/lib/core/exportRows";
import { straightOrderNote } from "@/lib/core/modeCompare";
import { planRoute, reorderPlan, repricePlan, FAR_WALK_KM } from "@/lib/core/route";
import type { Parcel, RouteSettings } from "@/lib/core/types";

const origin = { lat: 35.15, lng: 129.04 };
/** 북쪽으로 km만큼 떨어진 지점 (위도 1도 ≒ 111.2km) */
const north = (km: number) => ({ lat: origin.lat + km / 111.195, lng: origin.lng });
const parcel = (id: string, km: number): Parcel => ({ id, address: `확인용 ${id}`, rowNumbers: [1], coord: north(km), needsCheck: false }) as Parcel;
// 출발지 - 0.5km - a - 0.5km - b - 3km - c
const parcels = [parcel("a", 0.5), parcel("b", 1), parcel("c", 4)];
const settings = (mode: RouteSettings["mode"]): RouteSettings => ({ origin: { address: "출발", coord: origin }, date: "2027-03-15", departTime: "09:00", endMode: "lastParcel", mode, inspectMinutes: 10 });

describe("걷기엔 멀어요 — 도보에서 두 지점 직선거리가 2km를 넘는 구간", () => {
  it("기준은 2km이고, 넘는 구간에만 붙는다", () => {
    expect(FAR_WALK_KM).toBe(2);
    expect(straightDistanceKm(north(1), north(4))).toBeGreaterThan(FAR_WALK_KM);
    const plan = planRoute(settings("walk"), parcels);
    expect(plan.orderIds).toEqual(["a", "b", "c"]);
    expect(plan.legs.map((l) => !!l.farWalk)).toEqual([false, false, true]);
  });

  it("자차 · 대중교통에는 붙지 않는다", () => {
    for (const mode of ["car", "transit"] as const) {
      expect(planRoute(settings(mode), parcels).legs.some((l) => l.farWalk), mode).toBe(false);
    }
  });

  it("길찾기 값을 넣어도 남고(직선거리 기준), 시간 · 거리는 길찾기 값 그대로다", () => {
    const s = settings("walk");
    const plan = repricePlan(s, planRoute(s, parcels), [{ ok: true, minutes: 8, km: 0.6 }, { ok: true, minutes: 8, km: 0.6 }, { ok: true, minutes: 55, km: 3.6 }]);
    expect(plan.legs.map((l) => !!l.farWalk)).toEqual([false, false, true]);
    expect(plan.legs[2]).toMatchObject({ minutes: 55, distanceKm: 3.6 });
  });

  it("순서를 바꿔 새로 생긴 구간도 같은 기준으로 가린다", () => {
    const s = settings("walk");
    const { plan } = reorderPlan(s, planRoute(s, parcels), parcels, ["c", "a", "b"]);
    // 출발 → c(4km) 멂, c → a(3.5km) 멂, a → b(0.5km) 가까움
    expect(plan.legs.map((l) => !!l.farWalk)).toEqual([true, true, false]);
  });

  it("표시 글자에 '걷기엔 멀어요'가 추정값보다 앞에 붙는다", () => {
    const plan = planRoute(settings("walk"), parcels);
    expect(legMarks(plan.legs[2], plan.legs[1])).toBe("걷기엔 멀어요, 추정값");
    expect(legMarks(plan.legs[0], undefined)).toBe("추정값");
  });
});

describe("도보 결과의 엑셀", () => {
  it("파일 이름에 '도보'가 들어가고, 순서를 직선거리로 정했다는 안내가 있다", () => {
    const s = settings("walk");
    const plan = repricePlan(s, planRoute(s, parcels), [{ ok: true, minutes: 8, km: 0.6 }, { ok: true, minutes: 8, km: 0.6 }, { ok: true, minutes: 55, km: 3.6 }]);
    expect(exportFileName(s)).toBe("실태조사_동선_2027-03-15_도보.xlsx");
    const content = buildExportContent(s, plan, parcels);
    expect(content.notes.join("\n")).toContain("방문 순서는 직선거리로 어림해 정했고");
    expect(content.header).not.toContain("환승 횟수");
    const marks = content.rows.map((r) => String(r[content.header.indexOf("표시")]));
    expect(marks.filter((m) => m.includes("걷기엔 멀어요"))).toHaveLength(1);
  });

  it("모든 구간이 추정값이어도 순서를 직선거리로 정했다고 알린다. 길찾기로 확인했다는 말은 없다", () => {
    for (const mode of ["walk", "transit"] as const) {
      const s = settings(mode);
      const notes = buildExportContent(s, planRoute(s, parcels), parcels).notes.join("\n");
      expect(notes, mode).toContain("방문 순서는 직선거리로 어림해 정했습니다.");
      expect(notes, mode).not.toContain("길찾기로 확인했습니다");
    }
  });
});

describe("straightOrderNote — 비교 카드의 안내 (대중교통 · 도보)", () => {
  it("모두 잰 결과, 일부만 잰 결과, 하나도 못 잰 결과를 다르게 말한다", () => {
    expect(straightOrderNote({ estimatedLegs: 0, legs: 3 })).toBe("순서는 직선거리로 어림했어요. 정해진 구간만 실제 길로 쟀어요.");
    expect(straightOrderNote({ estimatedLegs: 1, legs: 3 })).toBe("순서는 직선거리로 어림했어요. 정해진 구간을 실제 길로 쟀고, 못 잰 1구간은 추정값이에요.");
    expect(straightOrderNote({ estimatedLegs: 3, legs: 3 })).toBe("순서는 직선거리로 어림했어요. 길찾기로 잰 구간이 없어 시간 · 거리도 모두 추정값이에요.");
  });
});
