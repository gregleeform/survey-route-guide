import { kakaoDirectionsUrl } from "@/lib/core/kakaoLink";
import type { StepInfo } from "@/lib/core/stepView";
import type { TravelMode } from "@/lib/core/types";

// Design Ref: §7.3 구간 하나씩 보기 — 지금 구간의 요약과 [이전] [다음] · 카카오맵 길찾기를 지도 아래쪽에 띄운다 (지도 크기는 그대로)
export default function StepBand({
  info,
  mode,
  day,
  onMove,
  onClose,
}: {
  info: StepInfo;
  mode: TravelMode;
  /** 나눴으면 보고 있는 일차(0부터), 아니면 null */
  day: number | null;
  onMove: (step: -1 | 1) => void;
  onClose: () => void;
}) {
  const name = (order: number | null) => (order === null || order === 0 ? "출발지" : `${day === null ? "" : `${day + 1}-`}${order}`);
  return (
    <div data-testid="step-band" className="rounded-xl border border-line-strong bg-white px-3 py-2 text-[13px] shadow-lg">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1">
          <strong data-testid="step-title">
            {name(info.fromOrder)} → {name(info.toOrder)}
          </strong>{" "}
          · {info.km.toFixed(1)}km · {info.minutes}분{info.estimated && " · 추정값"}
          {info.pending && " · 확인 중"}
          <span className="block truncate text-xs text-muted">
            {info.walk ? `도로 끝에서 걸어서${info.walkMeters !== undefined ? ` 약 ${info.walkMeters}m` : ""} · ` : ""}
            {info.to.name}
          </span>
        </p>
        <button type="button" data-testid="step-close" onClick={onClose} className="btn shrink-0">
          전체 보기
        </button>
      </div>
      <div className="mt-1 flex gap-1">
        <button type="button" data-testid="step-prev" disabled={!info.hasPrev} onClick={() => onMove(-1)} className="btn flex-1">
          ◀ 이전
        </button>
        <button type="button" data-testid="step-next" disabled={!info.hasNext} onClick={() => onMove(1)} className="btn flex-1">
          다음 ▶
        </button>
        <a data-testid="step-directions" href={kakaoDirectionsUrl(mode, info.from, info.to)} target="_blank" rel="noopener noreferrer" className="btn btn-primary flex-[1.4] whitespace-nowrap">
          카카오맵 길찾기
        </a>
      </div>
    </div>
  );
}
