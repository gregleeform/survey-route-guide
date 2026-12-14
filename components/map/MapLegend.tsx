import type { LegendItem } from "@/lib/core/mapDrawing";

const LINE_STYLES: Record<LegendItem["kind"], string> = { road: "", estimated: "border-dashed opacity-60", pending: "border-dotted opacity-30", walk: "border-dotted" };

// Design Ref: §7.3 지도 범례 — 지도를 가리지 않게 왼쪽 패널에 둔다. 날짜별 색은 바로 위의 '날짜별 보기'가 보여 준다.
export default function MapLegend({
  items,
  color,
  split,
  zones,
  parking,
  heights,
}: {
  /** 지도에 실제로 그린 선 모양 */
  items: LegendItem[];
  /** 선 모양을 설명할 때 쓰는 색 */
  color: string;
  /** 여러 날로 나눴는지 */
  split: boolean;
  zones: boolean;
  parking: boolean;
  /** 번호 아래에 해발이 보이는지 */
  heights: boolean;
}) {
  return (
    <div data-testid="legend" className="space-y-1 text-[13px]">
      {items.map((item) => (
        <p key={item.kind} className="flex items-center gap-2">
          <span aria-hidden className={`inline-block w-8 shrink-0 border-t-4 ${LINE_STYLES[item.kind]}`} style={{ borderColor: color }} />
          {item.label}
        </p>
      ))}
      {zones && (
        <p className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-4 w-8 shrink-0 rounded-full border border-dashed" style={{ borderColor: color }} />
          연한 면 = 그날 조사하는 곳
        </p>
      )}
      {parking && (
        <p className="flex items-center gap-2">
          <span aria-hidden className="flex w-8 shrink-0 justify-center">
            <span className="flex size-5 items-center justify-center rounded border-2 border-ink text-[11px] font-bold">P</span>
          </span>
          차 세우는 곳 (도로 끝)
        </p>
      )}
      <p className="text-xs text-muted">{split ? "마커의 1-3은 1일차 3번째 방문이에요." : "마커의 숫자는 방문 순서예요."} 검은 네모는 출발지예요.</p>
      {heights && (
        <p data-testid="legend-heights" className="text-xs text-muted">
          번호 아래는 해발, <b>▲</b>는 걸어서 오르는 높이(10m 이상)예요. 높이 자료: SRTM (U.S. Geological Survey)
        </p>
      )}
    </div>
  );
}
