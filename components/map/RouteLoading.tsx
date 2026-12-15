// Design Ref: §7.3 '동선 만드는 중 표시' — [동선 만들기]로 계산하는 동안 지도 위에 띄우는 창.
// 엉킨 선이 두 번 풀려 ㄹ(길)이 되는 그림 'ㄹ로 두 번 풀기'와, 지금 어느 단계인지 글로 보인다.
// 지도 상자 크기는 바꾸지 않고 겹쳐 띄울 뿐이다. 지도는 흐리게 덮여 눌리지 않는다. 움직임 줄이기를 켠 사람에게는 다 풀린 ㄹ만 보인다(globals.css).
// 보일지 말지는 Workspace가 정한다(routing).

import type { Stage, StageId } from "@/lib/core/routeStages";

const NUMBERS = ["①", "②", "③", "④"];

/** 그림 속 점: 출발지 ■와 필지 다섯 곳 (실제 필지 위치와 관계없는 상징) */
const DOTS: [number, number][] = [
  [154, 16],
  [154, 60],
  [22, 60],
  [22, 104],
  [154, 104],
];

export default function RouteLoading({ stages, current }: { stages: Stage[]; current: StageId | null }) {
  const found = stages.findIndex((s) => s.id === current);
  const at = found < 0 ? 0 : found; // 첫 알림 전에는 첫 단계
  return (
    <div data-testid="route-loading" data-stage={stages[at]?.id} className="no-print absolute inset-0 z-20 flex items-center justify-center bg-white/40 p-4">
      <div role="status" aria-live="polite" className="flex w-[min(264px,100%)] flex-col items-center gap-1.5 rounded-xl border border-line-strong bg-white px-4 pb-3 pt-3.5 shadow-lg max-md:px-3 max-md:pb-2.5 max-md:pt-2.5">
        <svg role="img" aria-label="엉킨 길을 두 번 풀어 ㄹ 모양이 되는 그림" viewBox="0 0 176 120" className="h-auto w-44 max-md:w-32">
          <polyline className="rl-s0" pathLength={100} points="22,16 154,60 154,16 22,104 22,60 154,104" fill="none" stroke="#6b7280" strokeWidth={3} strokeLinejoin="round" />
          <polyline className="rl-s1" pathLength={100} points="22,16 154,16 154,60 22,104 22,60 154,104" fill="none" stroke="#6b7280" strokeWidth={3} strokeLinejoin="round" />
          <circle className="rl-x0" cx={110} cy={45} r={11} fill="none" stroke="#c2410c" strokeWidth={2.5} />
          <circle className="rl-x1" cx={88} cy={82} r={11} fill="none" stroke="#c2410c" strokeWidth={2.5} />
          <polyline className="rl-ok" points="22,16 154,16 154,60 22,60 22,104 154,104" fill="none" stroke="#1d4ed8" strokeWidth={7} strokeLinejoin="miter" strokeLinecap="square" />
          {DOTS.map(([x, y]) => (
            <circle key={`${x},${y}`} cx={x} cy={y} r={5.5} fill="#111827" stroke="#fff" strokeWidth={2} />
          ))}
          <rect x={16} y={10} width={12} height={12} fill="#111827" stroke="#fff" strokeWidth={2} />
        </svg>
        <p className="m-0 text-sm font-bold text-ink">동선을 만드는 중이에요</p>
        <p data-testid="route-loading-line" className="m-0 text-xs text-gray-600">
          {stages[at]?.line}
        </p>
        <ol className="m-0 flex list-none items-center gap-1.5 p-0 text-[11px] text-gray-600 max-md:gap-1">
          {stages.map((s, i) => (
            <li
              key={s.id}
              data-testid="route-loading-step"
              data-state={i === at ? "now" : i < at ? "done" : "todo"}
              aria-current={i === at ? "step" : undefined}
              className={i === at ? "font-bold text-ink" : i < at ? "text-blue-700" : undefined}
            >
              {NUMBERS[i]} {s.label}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
