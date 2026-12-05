import { describe, expect, it } from "vitest";
import { canVisitStep, isStepDone, resolveStep, type ScreenFacts } from "@/lib/core/steps";

const facts = (over: Partial<ScreenFacts> = {}): ScreenFacts => ({ parcelCount: 0, hasResult: false, routing: false, ...over });

describe("canVisitStep — 갈 수 있는 단계", () => {
  it("처음에는 ① 목록 올리기만 갈 수 있다", () => {
    expect([1, 2, 3].map((s) => canVisitStep(s as 1 | 2 | 3, facts()))).toEqual([true, false, false]);
  });

  it("목록에 필지가 있으면 ② 고르기 · 설정에 갈 수 있다", () => {
    expect(canVisitStep(2, facts({ parcelCount: 3 }))).toBe(true);
    expect(canVisitStep(3, facts({ parcelCount: 3 }))).toBe(false);
  });

  it("③ 결과는 결과가 있거나 계산 중일 때 갈 수 있다", () => {
    expect(canVisitStep(3, facts({ parcelCount: 3, hasResult: true }))).toBe(true);
    expect(canVisitStep(3, facts({ parcelCount: 3, routing: true }))).toBe(true);
  });
});

describe("resolveStep — 지금 보여 줄 단계", () => {
  it("고른 단계에 갈 수 있으면 그대로 둔다 (① → ②로 저절로 넘어가지 않는다)", () => {
    expect(resolveStep(1, facts({ parcelCount: 3, hasResult: true }))).toBe(1);
    expect(resolveStep(2, facts({ parcelCount: 3, hasResult: true }))).toBe(2);
    expect(resolveStep(3, facts({ parcelCount: 3, hasResult: true }))).toBe(3);
  });

  it("결과를 버리면 ③에서 ②로 간다", () => {
    expect(resolveStep(3, facts({ parcelCount: 3 }))).toBe(2);
  });

  it("목록이 비면 ①로 간다", () => {
    expect(resolveStep(3, facts())).toBe(1);
    expect(resolveStep(2, facts())).toBe(1);
  });
});

describe("isStepDone — 끝난 단계 표시", () => {
  it("목록이 있으면 ①이, 결과가 있으면 ②가 끝난 단계다", () => {
    expect(isStepDone(1, facts())).toBe(false);
    expect(isStepDone(1, facts({ parcelCount: 1 }))).toBe(true);
    expect(isStepDone(2, facts({ parcelCount: 1 }))).toBe(false);
    expect(isStepDone(2, facts({ parcelCount: 1, hasResult: true }))).toBe(true);
    expect(isStepDone(3, facts({ parcelCount: 1, hasResult: true }))).toBe(false);
  });
});
