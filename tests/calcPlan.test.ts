// 플랜 23-1: 동선 계산(calcPlan)이 단계를 routeStages 목록 순서대로 알린다 — 가짜 fetch로 (DESIGN 7.3 '동선 만드는 중 표시')

import { afterEach, describe, expect, it, vi } from "vitest";
import { calcPlan } from "@/lib/client/calcPlan";
import { routeStages, type StageId } from "@/lib/core/routeStages";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";

const origin: Coord = { lat: 35.1, lng: 129.0 };
const at = (i: number): Coord => ({ lat: 35.1 + i * 0.001, lng: 129.0 });
const parcels: Parcel[] = [1, 2, 3].map((i) => ({ id: `p${i}`, address: `확인용 ${i}`, rowNumbers: [i], coord: at(i), needsCheck: false }));
const settings = (mode: RouteSettings["mode"], highFirst = false): RouteSettings => ({
  origin: { address: "출발", coord: origin },
  date: "2027-03-15",
  departTime: "09:00",
  endMode: "lastParcel",
  mode,
  inspectMinutes: 10,
  highFirst,
});

/** /api/matrix · /api/route-legs · /api/elevation에 알맞은 모양으로 답하는 가짜 fetch */
function fakeFetch(): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    const n = body.points.length;
    const square = <T,>(v: T) => Array.from({ length: n }, () => Array.from({ length: n }, () => v));
    if (url === "/api/matrix") return Response.json({ minutes: square(5), km: square(1), estimated: square(false), roadEnds: [], noRoad: [] });
    if (url === "/api/route-legs") return Response.json({ legs: Array.from({ length: n - 1 }, () => ({ ok: true, minutes: 5, km: 1 })) });
    if (url === "/api/elevation") return Response.json({ heights: body.points.map((_: Coord, i: number) => i * 10) });
    return new Response("없는 주소", { status: 404 });
  }) as typeof fetch;
}

async function stagesOf(s: RouteSettings): Promise<StageId[]> {
  const seen: StageId[] = [];
  await calcPlan(s, parcels, { onStage: (id) => seen.push(id) });
  return seen;
}

afterEach(() => vi.unstubAllGlobals());

describe("calcPlan — 단계 알림", () => {
  it.each([
    ["자차", settings("car")],
    ["도보", settings("walk")],
    ["대중교통", settings("transit")],
    ["도보 + 높은 곳 먼저", settings("walk", true)],
    ["대중교통 + 높은 곳 먼저", settings("transit", true)],
  ])("%s: 알린 단계가 routeStages 목록 순서 그대로다", async (_name, s) => {
    vi.stubGlobal("fetch", fakeFetch());
    expect(await stagesOf(s)).toEqual(routeStages(s.mode, !!s.highFirst).map((st) => st.id));
  });

  it("단계 알림을 넘기지 않아도 같은 결과를 계산한다 (비교 탭의 계산)", async () => {
    vi.stubGlobal("fetch", fakeFetch());
    const withHook = await calcPlan(settings("walk"), parcels, { onStage: () => {} });
    const without = await calcPlan(settings("walk"), parcels);
    expect(without.plan.orderIds).toEqual(withHook.plan.orderIds);
  });

  it("높이를 받으면 onHeights로 넘긴다", async () => {
    vi.stubGlobal("fetch", fakeFetch());
    const got: number[] = [];
    await calcPlan(settings("walk", true), parcels, { onHeights: (entries) => got.push(entries.length) });
    expect(got).toEqual([4]);
  });
});
