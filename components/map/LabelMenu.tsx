import { PARCELS_PER_DAY } from "@/lib/core/route";

// Design Ref: §7.3 지도의 작은 창 — 결과의 번호를 짧게 누르면 열린다. 끌기가 어려울 때의 다른 길이다.
export default function LabelMenu({
  title,
  address,
  canPrev,
  canNext,
  moveTo,
  onStep,
  onMoveDay,
  onClose,
}: {
  /** 지도의 번호 글 ("3" 또는 "1-3") */
  title: string;
  address: string;
  canPrev: boolean;
  canNext: boolean;
  /** 옮겨 갈 수 있는 다른 날: 일차(0부터)와 옮긴 뒤 그날의 곳 수 */
  moveTo: { day: number; size: number }[];
  onStep: (step: -1 | 1) => void;
  onMoveDay: (day: number) => void;
  onClose: () => void;
}) {
  return (
    <div data-testid="label-menu" role="dialog" aria-label={`${title}번 필지`} className="flex w-56 flex-col gap-1 rounded-xl border border-line-strong bg-white p-2 shadow-lg">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-[13px] break-keep">
          <strong>{title}</strong> {address}
        </p>
        <button type="button" data-testid="menu-close" aria-label="닫기" onClick={onClose} className="btn shrink-0 px-0!">
          ✕
        </button>
      </div>
      <div className="flex gap-1">
        <button type="button" data-testid="menu-prev" disabled={!canPrev} onClick={() => onStep(-1)} className="btn flex-1">
          앞 순서로
        </button>
        <button type="button" data-testid="menu-next" disabled={!canNext} onClick={() => onStep(1)} className="btn flex-1">
          뒤 순서로
        </button>
      </div>
      {moveTo.map(({ day, size }) => (
        <button key={day} type="button" data-testid={`menu-day-${day + 1}`} onClick={() => onMoveDay(day)} className="btn flex-col gap-0! py-1">
          {day + 1}일차로 옮기기
          {size >= PARCELS_PER_DAY && <span className="text-xs font-medium text-amber-800">옮기면 {day + 1}일차가 {size}곳이 돼요</span>}
        </button>
      ))}
    </div>
  );
}
