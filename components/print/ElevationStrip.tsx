import { heightScale } from "@/lib/core/elevationChart";
import { PRINT_STRIP_MM } from "@/lib/core/printLayout";
import type { GraphPoint } from "@/lib/core/terrain";

/** 왼쪽 설명 칸의 너비, 그래프 선이 놓이는 위 · 아래 (mm) */
const NOTE_MM = 34;
const [PLOT_TOP, PLOT_BOTTOM] = [4, 10.4];
const TEXT_MM = 1.95;

// Design Ref: §8.8 A4 한 장 — 종이 아래의 고도 띠 (플랜 18-5). 좌표 단위는 mm. 번호는 순서표와 같다(0 = 출발).
// 종이에서는 눌러 볼 수 없으므로 점마다 해발을 적는다. 필지 높이만 곧게 이었다
export default function ElevationStrip({ points, widthMm, color }: { points: GraphPoint[]; widthMm: number; color: string }) {
  const known = points.flatMap((p) => (p.height === null ? [] : [p.height]));
  const { min, max } = heightScale(known);
  const [left, right] = [NOTE_MM + 3, widthMm - 4];
  const x = (order: number) => left + (order / Math.max(1, points.length - 1)) * (right - left);
  const y = (height: number) => PLOT_BOTTOM - ((height - min) / (max - min)) * (PLOT_BOTTOM - PLOT_TOP);
  const climbNote = points.some((p) => p.walkedUp) ? "굵은 선: 걸어서 10m 이상 오름" : points.some((p) => p.rise !== undefined) ? "▲: 걸어서 10m 이상 오름" : "";

  return (
    <svg data-testid="print-elevation" className="shrink-0" style={{ width: `${widthMm}mm`, height: `${PRINT_STRIP_MM}mm` }} viewBox={`0 0 ${widthMm} ${PRINT_STRIP_MM}`} role="img" aria-label="방문 순서대로의 해발" fill="#000">
      <line x1="0" x2={widthMm} y1="0.4" y2="0.4" stroke="#737373" strokeWidth="0.2" />
      <g fontSize={TEXT_MM}>
        <text x="0" y="3.2" fontWeight="700">해발(m) · 필지 높이만 이음</text>
        <text x="0" y="6.2">{climbNote}</text>
        <text x="0" y="9.6">높이 자료: SRTM</text>
        <text x="0" y="12.4">(U.S. Geological Survey)</text>
      </g>
      <line x1={left - 2} x2={right + 2} y1={PLOT_BOTTOM + 0.4} y2={PLOT_BOTTOM + 0.4} stroke="#a3a3a3" strokeWidth="0.15" />
      {points.slice(1).map((to, i) => {
        const from = points[i];
        if (from.height === null || to.height === null) return null;
        return <line key={to.order} x1={x(from.order)} y1={y(from.height)} x2={x(to.order)} y2={y(to.height)} stroke={color} strokeWidth={to.walkedUp ? 1.1 : 0.35} strokeLinecap="round" />;
      })}
      {points.map((p) => (
        <g key={p.order} textAnchor="middle">
          {p.height !== null && (
            <>
              <circle cx={x(p.order)} cy={y(p.height)} r="0.55" />
              <text data-height="" x={x(p.order)} y={y(p.height) - 1.1} fontSize={TEXT_MM}>
                {p.height}
                {p.rise !== undefined && !p.walkedUp && "▲"}
              </text>
            </>
          )}
          <text data-order="" x={x(p.order)} y={PRINT_STRIP_MM - 0.6} fontSize="2.3" fontWeight="700">
            {p.id === "origin" ? (p.order === 0 ? "출발" : "복귀") : p.order}
          </text>
        </g>
      ))}
    </svg>
  );
}
