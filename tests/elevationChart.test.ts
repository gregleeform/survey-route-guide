// 플랜 18: 고도 그래프의 눈금 · 가로축 번호 (DESIGN 3.3 지형 보기)

import { describe, expect, it } from "vitest";
import { heightScale, orderLabels } from "@/lib/core/elevationChart";

describe("heightScale — 세로축", () => {
  it("값을 모두 담는 둥근 눈금을 세 칸 안팎으로 둔다", () => {
    expect(heightScale([98, 211, 140])).toEqual({ min: 50, max: 250, ticks: [50, 100, 150, 200, 250] });
    expect(heightScale([12, 61])).toEqual({ min: 0, max: 80, ticks: [0, 20, 40, 60, 80] });
  });

  it("평평한 곳은 40m 폭을 지켜 몇 m 차이가 산처럼 보이지 않게 한다", () => {
    const { min, max } = heightScale([7, 9]);
    expect(max - min).toBeGreaterThanOrEqual(40);
    expect(min).toBe(0);
  });
});

describe("orderLabels — 가로축 번호", () => {
  it("자리가 넉넉하면 모두 적는다", () => {
    expect([...orderLabels(5, 40, null)]).toEqual([0, 1, 2, 3, 4]);
  });

  it("좁으면 건너뛰며 적는다", () => {
    expect([...orderLabels(8, 9, null)]).toEqual([0, 2, 4, 6]);
  });

  it("고른 번호는 늘 적고, 겹칠 옆 번호는 뺀다", () => {
    expect([...orderLabels(8, 9, 3)].sort((a, b) => a - b)).toEqual([0, 3, 6]);
  });
});
