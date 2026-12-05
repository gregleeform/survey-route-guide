// 플랜 04-1: 길찾기 응답의 도로 좌표가 서버 → 브라우저 → 구간(Leg.path)까지 이어지는지

import { describe, expect, it, vi } from "vitest";
import { fetchCarLegs as requestCarLegs } from "@/lib/client/routeLegs";
import { legPoints, planRoute, reorderPlan, repricePlan, roadEndsFromPaths, type LegActual } from "@/lib/core/route";
import type { Parcel, RouteSettings } from "@/lib/core/types";
import { fetchCarLegs } from "@/lib/server/kakaoNavi";

const A = { lat: 35.18, lng: 129.07 };
const B = { lat: 35.19, lng: 129.08 };

const kakaoRoute = (sections: unknown) =>
  vi.fn(async () => new Response(JSON.stringify({ routes: [{ result_code: 0, summary: { distance: 1500, duration: 300 }, sections }] }))) as unknown as typeof fetch;

describe("서버: 구간 조회가 경로 좌표를 돌려준다", () => {
  it("모든 구역 · 도로의 좌표를 순서대로 잇고, 이어지는 같은 점은 하나로 친다", async () => {
    const f = kakaoRoute([
      { roads: [{ vertexes: [129.07, 35.18, 129.072, 35.181] }, { vertexes: [129.072, 35.181, 129.075, 35.183] }] },
      { roads: [{ vertexes: [129.075, 35.183, 129.08, 35.19] }] },
    ]);
    const [leg] = await fetchCarLegs([A, B], "K", { fetchImpl: f });
    expect(leg.ok && leg.path).toEqual([
      { lat: 35.18, lng: 129.07 },
      { lat: 35.181, lng: 129.072 },
      { lat: 35.183, lng: 129.075 },
      { lat: 35.19, lng: 129.08 },
    ]);
  });
});

describe("브라우저: 서버가 준 경로 좌표를 받는다", () => {
  const respond = (legs: unknown) => vi.fn(async () => new Response(JSON.stringify({ legs }))) as unknown as typeof fetch;

  it("좌표 목록은 그대로 받는다", async () => {
    const path = [A, B];
    const [leg] = await requestCarLegs([A, B], respond([{ ok: true, minutes: 5, km: 1.5, endGapMeters: 3, path }]));
    expect(leg.ok && leg.path).toEqual(path);
  });

  it("모양이 맞지 않는 좌표 목록은 버리고 나머지 값은 쓴다", async () => {
    for (const path of ["x", [A], [A, { lat: "1", lng: 2 }]]) {
      const [leg] = await requestCarLegs([A, B], respond([{ ok: true, minutes: 5, km: 1.5, path }]));
      expect(leg).toEqual({ ok: true, minutes: 5, km: 1.5 });
    }
  });
});

const parcel = (n: number): Parcel => ({ id: `p-${n}`, address: `주소${n}`, rowNumbers: [n], coord: { lat: A.lat + n * 0.01, lng: A.lng }, needsCheck: false });
const parcels = [parcel(1), parcel(2), parcel(3)];
const settings: RouteSettings = { origin: { address: "출발", coord: A }, date: "2026-12-05", departTime: "09:00", endMode: "return", mode: "car", inspectMinutes: 10 };
const path = (i: number) => [
  { lat: A.lat, lng: A.lng + i / 1000 },
  { lat: B.lat, lng: B.lng + i / 1000 },
];

describe("구간: 조회한 경로 좌표가 Leg.path로 이어진다", () => {
  const base = planRoute(settings, parcels);
  const priced = repricePlan(settings, base, base.legs.map((_, i): LegActual => ({ ok: true, minutes: 5, km: 1, path: path(i) })));

  it("조회에 성공한 구간은 경로 좌표를 갖는다", () => {
    expect(priced.legs.map((l) => l.path)).toEqual(base.legs.map((_, i) => path(i)));
  });

  it("조회에 실패한 구간은 경로 좌표가 없다", () => {
    const failed = repricePlan(settings, base, base.legs.map((): LegActual => ({ ok: false })));
    expect(failed.legs.every((l) => l.path === undefined)).toBe(true);
  });

  it("순서를 바꾸면 그대로 남은 구간은 좌표를 지키고, 새 구간은 다시 조회할 때까지 좌표가 없다", () => {
    const ids = [priced.orderIds[1], priced.orderIds[0], priced.orderIds[2]];
    const { plan, freshLegIndexes } = reorderPlan(settings, priced, parcels, ids);
    expect(freshLegIndexes.length).toBeGreaterThan(0);
    plan.legs.forEach((leg, i) => {
      if (freshLegIndexes.includes(i)) expect(leg.path).toBeUndefined();
      else expect(leg.path).toBeDefined();
    });
    const again = repricePlan(settings, plan, plan.legs.map((_, i): LegActual => (freshLegIndexes.includes(i) ? { ok: true, minutes: 7, km: 2, path: path(40 + i) } : { ok: false })));
    freshLegIndexes.forEach((i) => expect(again.legs[i].path).toEqual(path(40 + i)));
    expect(again.legs.every((l) => l.path)).toBe(true);
  });
});

describe("순서를 바꾼 뒤에도 도로가 없는 필지는 도로 끝 좌표로 묻는다", () => {
  const roadEnd = { lat: A.lat + 0.015, lng: A.lng + 0.001 };
  const base = planRoute(settings, parcels);
  // p-2로 가는 구간의 길찾기는 필지가 아니라 도로 끝에서 끝났다 (필지까지 595m)
  const priced = repricePlan(
    settings,
    base,
    base.legs.map((l, i): LegActual => ({ ok: true, minutes: 5, km: 1, endGapMeters: l.to === "p-2" ? 595 : 3, path: l.to === "p-2" ? [A, roadEnd] : path(i) })),
  );

  it("걸어야 하는 필지의 도로 끝은 그 필지에 도착하는 구간의 경로 마지막 점이다", () => {
    expect([...roadEndsFromPaths(priced)]).toEqual([["p-2", roadEnd]]);
  });

  it("바뀐 순서의 구간 지점은 그 필지 자리에 도로 끝 좌표를 쓴다", () => {
    const ids = [...priced.orderIds].reverse();
    const { plan } = reorderPlan(settings, priced, parcels, ids);
    const points = legPoints(settings, plan, parcels, roadEndsFromPaths(priced));
    const at = plan.legs.findIndex((l) => l.to === "p-2");
    expect(points[at + 1]).toEqual(roadEnd);
  });

  it("경로 좌표가 없으면 도로 끝을 지어내지 않는다", () => {
    const noPath = repricePlan(settings, base, base.legs.map((l): LegActual => ({ ok: true, minutes: 5, km: 1, endGapMeters: l.to === "p-2" ? 595 : 3 })));
    expect(roadEndsFromPaths(noPath).size).toBe(0);
  });
});
