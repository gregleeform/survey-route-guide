import { describe, expect, it } from "vitest";
import { canVisitStep, depthOf, historyMoves, isStepDone, resolveStep, type ScreenFacts } from "@/lib/core/steps";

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

describe("historyMoves — 화면의 단계에 맞춰 브라우저 기록을 몇 칸 옮길지 (플랜 27)", () => {
  it("같은 단계면 그대로 둔다", () => {
    expect(historyMoves(1, 1)).toEqual({ push: [], back: 0 });
    expect(historyMoves(3, 3)).toEqual({ push: [], back: 0 });
  });
  it("앞으로 가면 한 단계씩 쌓는다: 건너뛰어도 뒤로 가기는 바로 앞 단계다", () => {
    expect(historyMoves(1, 2)).toEqual({ push: [2], back: 0 });
    expect(historyMoves(1, 3)).toEqual({ push: [2, 3], back: 0 });
  });
  it("앞 단계로 가면 쌓은 만큼 되돌린다: 뒤로 가기가 다시 뒤 단계를 열지 않는다", () => {
    expect(historyMoves(3, 2)).toEqual({ push: [], back: 1 });
    expect(historyMoves(3, 1)).toEqual({ push: [], back: 2 });
  });
});

describe("depthOf — 브라우저 기록에 적어 둔 단계 읽기", () => {
  it("적어 둔 단계를 읽는다", () => {
    expect(depthOf({ step: 2, __NA: true })).toBe(2);
    expect(depthOf({ step: 3 })).toBe(3);
  });
  it("적은 것이 없거나 모르는 값이면 ①로 본다", () => {
    for (const state of [null, undefined, {}, { step: 0 }, { step: 4 }, { step: "3" }, "3"]) expect(depthOf(state)).toBe(1);
  });
});
