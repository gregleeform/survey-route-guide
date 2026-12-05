import type { LegendItem } from "@/lib/core/mapDrawing";

const LINE_STYLES: Record<LegendItem["kind"], string> = { road: "", estimated: "border-dashed opacity-60", pending: "border-dotted opacity-30", walk: "border-dotted" };

// Design Ref: §7.3 지도 범례 — 지도를 가리지 않게 왼쪽 패널에 둔다. 날짜별 색은 바로 위의 '날짜별 보기'가 보여 준다.
export default function MapLegend({
  items,
  color,
  split,
}: {
  /** 지도에 실제로 그린 선 모양 */
  items: LegendItem[];
  /** 선 모양을 설명할 때 쓰는 색 */
  color: string;
  /** 여러 날로 나눴는지 */
  split: boolean;
}) {
  return (
    <div data-testid="legend" className="space-y-1 text-[13px]">
      {items.map((item) => (
        <p key={item.kind} className="flex items-center gap-2">
          <span aria-hidden className={`inline-block w-8 shrink-0 border-t-4 ${LINE_STYLES[item.kind]}`} style={{ borderColor: color }} />
          {item.label}
        </p>
      ))}
      <p className="text-xs text-muted">{split ? "마커의 1-3은 1일차 3번째 방문이에요." : "마커의 숫자는 방문 순서예요."} 검은 네모는 출발지예요.</p>
    </div>
  );
}
