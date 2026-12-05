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
