// 플랜 23-1: 동선 만드는 중 표시의 단계 목록 (DESIGN 7.3 '동선 만드는 중 표시')

import { describe, expect, it } from "vitest";
import { routeStages } from "@/lib/core/routeStages";

const ids = (mode: Parameters<typeof routeStages>[0], highFirst: boolean) => routeStages(mode, highFirst).map((s) => s.id);

describe("routeStages — 이동 수단별 단계", () => {
  it("자차는 구간 시간 → 순서 → 길 그리기 세 단계다", () => {
    expect(ids("car", false)).toEqual(["times", "order", "draw"]);
  });

  it("도보 · 대중교통은 순서 → 길 그리기 두 단계다", () => {
    expect(ids("walk", false)).toEqual(["order", "draw"]);
    expect(ids("transit", false)).toEqual(["order", "draw"]);
  });

  it("높은 곳 먼저를 켠 도보 · 대중교통은 높이 받기가 앞에 붙어 세 단계다", () => {
    expect(ids("walk", true)).toEqual(["heights", "order", "draw"]);
    expect(ids("transit", true)).toEqual(["heights", "order", "draw"]);
  });

  it("자차는 높은 곳 먼저를 켜 두어도 단계가 같다 (그 옵션은 도보 · 대중교통의 순서에만 쓴다)", () => {
    expect(ids("car", true)).toEqual(ids("car", false));
  });

  it("단계마다 이름표와 '지금 하는 일' 한 줄이 있다", () => {
    for (const s of routeStages("car", false)) {
      expect(s.label.length).toBeGreaterThan(0);
      expect(s.line).toMatch(/중$/);
    }
  });
});
