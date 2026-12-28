// Design Ref: §7.3 단계와 패널 — 단계는 화면 상태에서 계산하고 저장하지 않는다.

export type Step = 1 | 2 | 3;

export const STEPS: readonly { step: Step; label: string }[] = [
  { step: 1, label: "목록 올리기" },
  { step: 2, label: "고르기 · 설정" },
  { step: 3, label: "결과 · 내보내기" },
];

export type ScreenFacts = {
  /** 목록에 있는 필지 수 (확인 필요 포함) */
  parcelCount: number;
  hasResult: boolean;
  /** 동선을 계산하는 중 */
  routing: boolean;
};

export function canVisitStep(step: Step, facts: ScreenFacts): boolean {
  if (step === 1) return true;
  if (step === 2) return facts.parcelCount > 0;
  return facts.hasResult || facts.routing;
}

/** 사용자가 고른 단계(wanted)에 갈 수 없게 됐으면, 그 앞의 갈 수 있는 단계를 돌려준다 */
export function resolveStep(wanted: Step, facts: ScreenFacts): Step {
  let step = wanted;
  while (step > 1 && !canVisitStep(step, facts)) step = (step - 1) as Step;
  return step;
}

export function isStepDone(step: Step, facts: ScreenFacts): boolean {
  if (step === 1) return facts.parcelCount > 0;
  if (step === 2) return facts.hasResult;
  return false;
}

/** 브라우저 기록 한 칸에 적어 둔 단계. 적은 것이 없으면 ① (처음 연 화면) */
export function depthOf(state: unknown): Step {
  const step = typeof state === "object" && state !== null ? (state as { step?: unknown }).step : undefined;
  return step === 2 || step === 3 ? step : 1;
}

/**
 * 기록의 깊이(depth)를 화면의 단계(step)에 맞추려면 할 일. 기록은 늘 ① · ② · ③ 순서로 한 칸씩 쌓여 있어,
 * 단계 표시로 건너뛰었거나 결과를 버려 밀려난 뒤에도 브라우저의 뒤로 가기가 바로 앞 단계로 간다
 */
export function historyMoves(depth: Step, step: Step): { push: Step[]; back: number } {
  const push = STEPS.map((s) => s.step).filter((s) => s > depth && s <= step);
  return { push, back: Math.max(0, depth - step) };
}
