// 플랜 04: 지도에 그릴 모양 (지도 SDK와 무관한 순수 계산)

import { describe, expect, it } from "vitest";
import { PATH_TOLERANCE_M, routeDrawing, thinPath } from "@/lib/core/mapDrawing";
import { offsetCoord } from "@/lib/core/roadEnd";
import { planRoute, repricePlan, type LegActual } from "@/lib/core/route";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";

const ORIGIN = { lat: 35.18, lng: 129.07 };
const parcel = (n: number): Parcel => ({ id: `p-${n}`, address: `주소${n}`, rowNumbers: [n], coord: { lat: ORIGIN.lat + n * 0.01, lng: ORIGIN.lng }, needsCheck: false });
const four = [parcel(1), parcel(2), parcel(3), parcel(4)];
const settings = (over: Partial<RouteSettings> = {}): RouteSettings => ({
  origin: { address: "출발", coord: ORIGIN },
  date: "2026-12-05",
  departTime: "09:00",
  endMode: "return",
  mode: "car",
  inspectMinutes: 10,
  ...over,
});
const coordOf = (id: string): Coord => (id === "origin" ? ORIGIN : four.find((p) => p.id === id)!.coord!);

describe("routeDrawing — 지도에 그릴 경로", () => {
  it("방문 순번은 1부터 순서대로 필지에 붙는다", () => {
    const s = settings({ endMode: "lastParcel" });
    const plan = planRoute(s, four);
    const d = routeDrawing(s, plan, four);
    expect(Object.keys(d.order).sort()).toEqual(["p-1", "p-2", "p-3", "p-4"]);
    plan.orderIds.forEach((id, i) => expect(d.order[id]).toBe(i + 1));
  });

  it("경로 좌표가 없으면 구간마다 선 하나로 지점끼리 잇고, 앞 선의 끝이 다음 선의 시작이다", () => {
    const s = settings({ endMode: "lastParcel" });
    const d = routeDrawing(s, planRoute(s, four), four);
    expect(d.segments).toHaveLength(4);
    expect(d.segments[0].points[0]).toEqual(ORIGIN);
    d.segments.forEach((x) => expect(x.points).toHaveLength(2));
    for (let i = 1; i < d.segments.length; i++) expect(d.segments[i].points[0]).toEqual(d.segments[i - 1].points[1]);
  });

  it("출발지로 돌아오기: 마지막 선이 출발지로 돌아온다", () => {
    const s = settings();
    const d = routeDrawing(s, planRoute(s, four), four);
    expect(d.segments).toHaveLength(5);
    expect(d.segments.at(-1)?.points.at(-1)).toEqual(ORIGIN);
  });

  it("추정값 구간은 추정값 선(점선), 길찾기 값을 받은 구간은 실선이다", () => {
    const s = settings();
    const plan = planRoute(s, four);
    const priced = repricePlan(s, plan, plan.legs.map((_, i): LegActual => (i % 2 === 0 ? { ok: true, minutes: 5, km: 1 } : { ok: false })));
    expect(routeDrawing(s, priced, four).segments.map((x) => x.kind)).toEqual(["road", "estimated", "road", "estimated", "road"]);
  });

  it("경로 좌표가 있으면 그 좌표를 따라 그린다. 지도를 맞출 범위에도 들어간다", () => {
    const s = settings({ endMode: "lastParcel" });
    const plan = planRoute(s, four);
    const detour = { lat: ORIGIN.lat, lng: ORIGIN.lng + 0.5 };
    const priced = repricePlan(s, plan, plan.legs.map((l): LegActual => ({ ok: true, minutes: 5, km: 1, path: [coordOf(l.from), detour, coordOf(l.to)] })));
    const d = routeDrawing(s, priced, four);
    d.segments.forEach((x, i) => expect(x.points).toEqual(priced.legs[i].path));
    expect(d.points).toContainEqual(detour);
    four.forEach((p) => expect(d.points).toContainEqual(p.coord));
  });

  it("도로 끝에서 걸어야 하는 필지는 도로 끝(경로의 마지막 점)에서 필지까지 걷는 선을 따로 그린다", () => {
    const s = settings({ endMode: "lastParcel" });
    const plan = planRoute(s, four);
    const roadEnd = (to: string) => ({ lat: coordOf(to).lat, lng: coordOf(to).lng - 0.004 }); // 필지에서 360m쯤 못 미친 곳
    const priced = repricePlan(
      s,
      plan,
      plan.legs.map((l, i): LegActual => ({ ok: true, minutes: 5, km: 1, endGapMeters: i === 1 ? 360 : 3, path: [coordOf(l.from), i === 1 ? roadEnd(l.to) : coordOf(l.to)] })),
    );
    const d = routeDrawing(s, priced, four);
    const walks = d.segments.filter((x) => x.kind === "walk");
    expect(walks).toEqual([{ kind: "walk", points: [roadEnd(priced.legs[1].to), coordOf(priced.legs[1].to)], leg: 1 }]);
    expect(d.segments).toHaveLength(plan.legs.length + 1);
  });

  it("도로 끝 필지라도 경로 좌표가 없으면 걷는 선을 지어내지 않는다", () => {
    const s = settings({ endMode: "lastParcel" });
    const plan = planRoute(s, four);
    const priced = repricePlan(s, plan, plan.legs.map((_, i): LegActual => ({ ok: true, minutes: 5, km: 1, endGapMeters: i === 1 ? 360 : 3 })));
    expect(routeDrawing(s, priced, four).segments.some((x) => x.kind === "walk")).toBe(false);
  });

  it("필지가 없으면 아무것도 그리지 않는다", () => {
    const s = settings();
    expect(routeDrawing(s, planRoute(s, []), [])).toEqual({ segments: [], order: {}, points: [] });
  });
});

describe("thinPath — 경로 좌표 솎기", () => {
  const east = (m: number) => offsetCoord(ORIGIN, m, 90);
  /** 동쪽으로 m미터 간 곳에서 북쪽으로 off미터 벗어난 점 */
  const at = (m: number, off = 0) => offsetCoord(east(m), off, 0);
  const round = (p: Coord) => ({ lat: Number(p.lat.toFixed(6)), lng: Number(p.lng.toFixed(6)) });

  it("곧은 길의 중간 점은 버리고 처음과 끝은 남긴다", () => {
    const path = [0, 10, 20, 30, 40, 50].map((m) => at(m));
    expect(thinPath(path)).toEqual([round(path[0]), round(path[5])]);
  });

  it("허용 오차보다 크게 꺾인 점은 남기고, 작게 흔들린 점은 버린다", () => {
    const path = [at(0), at(50, PATH_TOLERANCE_M / 2), at(100), at(150, 30), at(200)];
    expect(thinPath(path)).toEqual([path[0], path[2], path[3], path[4]].map(round));
  });

  it("버린 점은 모두 남은 선에서 허용 오차 안에 있다 (구불구불한 길)", () => {
    const path = Array.from({ length: 200 }, (_, i) => at(i * 7, Math.sin(i / 6) * 40));
    const thinned = thinPath(path);
    expect(thinned.length).toBeLessThan(path.length / 2);
    const flat = (p: Coord) => [(p.lng - ORIGIN.lng) * 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180), (p.lat - ORIGIN.lat) * 110540];
    const toSegment = (p: number[], a: number[], b: number[]) => {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    };
    const line = thinned.map(flat);
    for (const p of path.map(flat)) {
      expect(Math.min(...line.slice(1).map((b, i) => toSegment(p, line[i], b)))).toBeLessThan(PATH_TOLERANCE_M + 0.2);
    }
  });

  it("처음과 끝이 같은 길(돌아오는 길)도 모양을 잃지 않는다", () => {
    const loop = [at(0), at(100), at(100, 100), at(0, 100), at(0)];
    expect(thinPath(loop)).toEqual(loop.map(round));
  });

  it("점이 2개 이하면 자릿수만 줄인다", () => {
    expect(thinPath([{ lat: 35.123456789, lng: 129.987654321 }])).toEqual([{ lat: 35.123457, lng: 129.987654 }]);
    expect(thinPath([])).toEqual([]);
  });
});

describe("확인 중인 구간 (04-5-1)", () => {
  it("추정값 선과 다른 '확인 중' 선이다", () => {
    const s = settings();
    const plan = planRoute(s, four);
    const checking = { ...plan, legs: plan.legs.map((l, i) => (i === 0 ? { ...l, pending: true } : l)) };
    expect(routeDrawing(s, checking, four).segments.map((x) => x.kind)).toEqual(["pending", "estimated", "estimated", "estimated", "estimated"]);
  });
});
