import { useEffect, useEffectEvent, useRef } from "react";
import { depthOf, historyMoves, type Step } from "@/lib/core/steps";

// Design Ref: §7.3 '← 뒤로' — 브라우저의 뒤로 가기도 앞 단계로 간다.
// 화면의 단계가 먼저이고 브라우저 기록이 따라간다. 주소는 그대로 두고 기록에 단계 번호만 적는다 (창을 닫으면 사라진다)
export function useStepHistory({ step, onStep, closeDialog }: {
  /** 지금 화면에 보이는 단계 */
  step: Step;
  /** 브라우저의 뒤로 · 앞으로 가기로 옮길 단계 */
  onStep: (step: Step) => void;
  /** 단계 위에 열린 창(인쇄 미리보기 등)이 있으면 닫고 true. 이때 단계는 그대로 둔다 */
  closeDialog: () => boolean;
}) {
  /** 기록을 우리가 되돌리는 중: 이때 오는 알림은 사용자가 누른 것이 아니다 */
  const moving = useRef(false);

  const sync = useEffectEvent(() => {
    if (moving.current) return; // 끝나면 다시 맞춘다
    const { push, back } = historyMoves(depthOf(window.history.state), step);
    for (const s of push) window.history.pushState({ step: s }, "");
    if (back > 0) {
      moving.current = true;
      window.history.go(-back);
    }
  });

  const pop = useEffectEvent(() => {
    const ours = moving.current;
    moving.current = false;
    if (!ours && !closeDialog()) onStep(depthOf(window.history.state));
  });

  useEffect(() => {
    sync();
  }, [step]);

  useEffect(() => {
    const onPop = () => {
      pop();
      // 갈 수 없는 단계였거나(앞으로 가기) 창만 닫았으면 화면의 단계는 그대로다: 화면이 바뀐 뒤에 기록을 다시 맞춘다
      setTimeout(() => sync(), 0);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
}
