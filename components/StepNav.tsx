import { canVisitStep, isStepDone, STEPS, type ScreenFacts, type Step } from "@/lib/core/steps";

// Design Ref: §7.3 단계 표시 — 갈 수 있는 단계를 누르면 그 단계의 패널을 보여 준다
export default function StepNav({ current, facts, onSelect }: { current: Step; facts: ScreenFacts; onSelect: (step: Step) => void }) {
  return (
    <nav aria-label="진행 단계">
      <ol className="flex items-center md:gap-1.5">
        {STEPS.map(({ step, label }, i) => {
          const here = step === current;
          const done = !here && isStepDone(step, facts);
          return (
            <li key={step} className="flex items-center md:gap-1.5">
              {i > 0 && <span aria-hidden className="hidden h-0.5 w-6 bg-line-strong md:block" />}
              <button
                type="button"
                data-testid={`step-${step}`}
                aria-current={here ? "step" : undefined}
                disabled={!canVisitStep(step, facts)}
                onClick={() => onSelect(step)}
                className={`flex min-h-11 items-center gap-1.5 whitespace-nowrap px-1 text-xs disabled:text-gray-500 md:px-2 md:text-sm ${here ? "font-bold" : ""}`}
              >
                <span
                  aria-hidden
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] md:h-6 md:w-6 md:text-xs ${
                    done ? "bg-ink text-white" : here ? "border-2 border-ink" : "border border-gray-500"
                  }`}
                >
                  {done ? "✓" : step}
                </span>
                {label}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
