// 플랜 09-1 · 09-2: 지도 흐리게 — 우리나라를 덮는 면에서 경로 주변만 뚫는다

import { describe, expect, it } from "vitest";
import { BAND_PX, dimPolygons, type DimPolygon } from "@/lib/core/mapFocus";
import { offsetCoord } from "@/lib/core/roadEnd";
import type { Coord } from "@/lib/core/types";

const O = { lat: 35.18, lng: 129.07 };
/** 동쪽 e, 북쪽 n 미터 */
const at = (e: number, n: number) => offsetCoord(offsetCoord(O, e, 90), n, 0);
const MPP = 4; // 띠의 반폭은 BAND_PX * 4 미터
const half = BAND_PX * MPP;

const inRing = (p: Coord, ring: Coord[]) => ring.reduce((inside, a, i) => {
  const b = ring[(i + 1) % ring.length];
  return a.lat > p.lat !== b.lat > p.lat && p.lng < a.lng + ((p.lat - a.lat) / (b.lat - a.lat)) * (b.lng - a.lng) ? !inside : inside;
}, false);
/** 흐려지는 자리인지 (면마다 바깥 고리 안이면서 구멍 밖) */
const isDim = (p: Coord, polygons: DimPolygon[]) => polygons.some((rings) => rings.filter((r) => inRing(p, r)).length % 2 === 1);
const holes = (polygons: DimPolygon[]) => polygons.reduce((sum, rings) => sum + rings.length - 1, 0);

describe("dimPolygons", () => {
  it("경로도 지점도 없으면 우리나라를 덮는 면 하나이고 구멍이 없다", () => {
    const d = dimPolygons([], [], MPP);
    expect(d).toHaveLength(1);
    expect(d[0]).toHaveLength(1);
    for (const p of [{ lat: 33.2, lng: 126.5 }, { lat: 37.57, lng: 126.98 }, { lat: 35.18, lng: 129.07 }, { lat: 37.9, lng: 130.9 }]) expect(isDim(p, d)).toBe(true);
  });

  it("구간 하나: 선 주변은 밝고 띠 밖은 흐리다", () => {
    const d = dimPolygons([[at(0, 0), at(2000, 0)]], [], MPP);
    expect(holes(d)).toBe(1);
    for (const p of [at(0, 0), at(1000, 0), at(1000, half * 0.8), at(2000, -half * 0.8)]) expect(isDim(p, d)).toBe(false);
    for (const p of [at(1000, half * 1.5), at(1000, -half * 1.5), at(2000 + half * 1.5, 0)]) expect(isDim(p, d)).toBe(true);
  });

  it("겹치는 두 띠는 구멍 하나로 합쳐진다 (겹친 곳이 다시 흐려지지 않는다)", () => {
    const d = dimPolygons([[at(0, 0), at(2000, 0)], [at(0, half), at(2000, half)]], [], MPP);
    expect(holes(d)).toBe(1);
    expect(isDim(at(1000, half / 2), d)).toBe(false);
  });

  it("같은 길을 오가는 경로도 구멍 하나다", () => {
    const d = dimPolygons([[at(0, 0), at(1500, 0), at(0, 0)], [at(1500, 0), at(0, 0)]], [], MPP);
    expect(holes(d)).toBe(1);
    expect(isDim(at(700, 0), d)).toBe(false);
  });

  it("길이 한 바퀴 돌면 안쪽의 길 없는 곳은 다시 흐리다", () => {
    const d = dimPolygons([[at(0, 0), at(2000, 0), at(2000, 2000), at(0, 2000), at(0, 0)]], [], MPP);
    expect(isDim(at(1000, 1000), d)).toBe(true);
    expect(isDim(at(1000, 0), d)).toBe(false);
    expect(isDim(at(5000, 5000), d)).toBe(true);
  });

  it("필지 · 출발지 둘레는 경로가 없어도 밝다", () => {
    const d = dimPolygons([], [at(0, 0), at(3000, 0)], MPP);
    expect(holes(d)).toBe(2);
    expect(isDim(at(0, half * 0.8), d)).toBe(false);
    expect(isDim(at(1500, 0), d)).toBe(true);
  });

  it("확대하면(화면 1px이 짧아지면) 띠도 좁아진다", () => {
    const near = dimPolygons([[at(0, 0), at(2000, 0)]], [], 1);
    expect(isDim(at(1000, half * 0.8), near)).toBe(true);
    expect(isDim(at(1000, BAND_PX * 0.8), near)).toBe(false);
  });
});
