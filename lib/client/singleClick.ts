import type { MouseEvent } from "react";

/** 빠르게 두 번 누르면 한 번으로 친다: 단계가 바뀌어도 같은 자리에 있는 단추라, 두 번째 누름이 다음 단계의 단추에 닿는다 (DESIGN 7.3 '← 뒤로') */
export const singleClick = (run: () => void) => (e: MouseEvent) => {
  if (e.detail < 2) run();
};
