// 플랜 04-4: 범례에 적을 선 모양 — 이동 수단과 동선에 실제로 있는 선만 (종이 범례(플랜 10)도 같은 함수를 쓴다)

import { describe, expect, it } from "vitest";
import { legendItems, type DrawnLine } from "@/lib/core/mapDrawing";
import type { TravelMode } from "@/lib/core/types";

const lines = (...kinds: DrawnLine["kind"][]) => kinds.map((kind) => ({ kind, points: [] }));

describe("legendItems", () => {
  it.each<[TravelMode, string]>([
    ["car", "도로를 따라간 길"],
    ["walk", "걸어서 이동 (지점끼리 직선)"],
    ["transit", "대중교통 이동 (지점끼리 직선)"],
  ])("%s: 길찾기 구간만 있으면 그 수단의 선 하나만 적는다", (mode, label) => {
    expect(legendItems(mode, lines("road", "road"))).toEqual([{ kind: "road", label }]);
  });

  it("추정값 구간과 도로 끝 도보가 있으면 더하고, 선의 순서와 상관없이 늘 같은 차례로 적는다", () => {
    expect(legendItems("car", lines("walk", "estimated", "road", "walk")).map((i) => [i.kind, i.label])).toEqual([
      ["road", "도로를 따라간 길"],
      ["estimated", "추정값 (직선거리)"],
      ["walk", "도로 끝에서 걸어서"],
    ]);
  });

  it("모든 구간이 추정값이면 길찾기 선은 적지 않는다", () => {
    expect(legendItems("car", lines("estimated")).map((i) => i.kind)).toEqual(["estimated"]);
  });

  it("그린 선이 없으면 비어 있다", () => {
    expect(legendItems("car", [])).toEqual([]);
  });
});
