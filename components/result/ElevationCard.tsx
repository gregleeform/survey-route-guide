import { useState } from "react";
import { heightScale, orderLabels } from "@/lib/core/elevationChart";
import type { OrderCompare, OrderTotals } from "@/lib/core/orderCompare";
import type { GraphPoint } from "@/lib/core/terrain";

const WIDTH = 320;
const HEIGHT = 150;
const [LEFT, RIGHT, TOP, BOTTOM] = [38, 8, 14, 20];
const PLOT_W = WIDTH - LEFT - RIGHT;
const PLOT_H = HEIGHT - TOP - BOTTOM;
/** 비교하는 순서(오르막을 따지지 않은 순서)의 선 색 */
const PLAIN = "#6b7280";

/** 비교 표의 선 모양 표시 */
const Stroke = ({ color, dashed }: { color: string; dashed?: boolean }) => (
  <span aria-hidden className={`mr-1.5 inline-block w-5 border-t-[3px] align-middle ${dashed ? "border-dashed" : ""}`} style={{ borderColor: color }} />
);

// Design Ref: §3.3 지형 보기 (플랜 18-3) — ③ 패널의 고도 그래프. 가로축은 방문 순서, 세로축은 해발.
// 번호를 누르면 지도의 같은 번호와 함께 진해진다. 필지 높이만 곧게 이었고 길 중간의 높이는 모른다.
export default function ElevationCard({
  title,
  climb,
  points,
  color,
  addressOf,
  focusId,
  onFocus,
  compare,
}: {
  /** "높낮이" 또는 "높낮이 · 1일차" */
  title: string;
  /** "걸어서 ↑170m ↓158m" (걷는 구간이 없으면 빈 글) */
  climb: string;
  points: GraphPoint[];
  color: string;
  addressOf: (id: string) => string;
  /** 지도와 함께 진해진 지점 (필지 id 또는 "origin") */
  focusId: string | null;
  onFocus: (id: string | null) => void;
  /** '높은 곳 먼저' 결과: 오르막을 따지지 않은 순서와 비교한다 (없으면 null) */
  compare: OrderCompare | null;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const known = points.flatMap((p) => (p.height === null ? [] : [p.height]));
  const plainHeights = compare?.plainHeights ?? null;
  const { min, max, ticks } = heightScale([...known, ...(plainHeights ?? [])]);
  const spacing = PLOT_W / Math.max(1, points.length - 1);
  const x = (order: number) => LEFT + order * spacing;
  const y = (height: number) => TOP + PLOT_H - ((height - min) / (max - min)) * PLOT_H;
  // 돌아온 출발지는 처음의 출발지와 id가 같다. 고른 표시는 처음 것에만 한다
  const focused = points.find((p) => p.id === focusId) ?? null;
  const read = (hover === null ? null : points[hover]) ?? focused;
  const labels = orderLabels(points.length, spacing, focused?.order ?? null);
  // 해발을 아는 이웃끼리만 잇는다
  const segments = points.slice(1).flatMap((to, i) => {
    const from = points[i];
    return from.height === null || to.height === null ? [] : [{ from, to, a: [x(from.order), y(from.height)], b: [x(to.order), y(to.height)] }];
  });
  const name = (p: GraphPoint) => (p.id === "origin" ? "출발지" : `${p.order}번 ${addressOf(p.id)}`);
  const value = (p: GraphPoint) => `${p.height === null ? "해발 모름" : `해발 ${p.height}m`}${p.rise === undefined ? "" : ` · 걸어서 ▲${p.rise}m`}`;
  const toggle = (p: GraphPoint) => onFocus(p.id === focusId ? null : p.id);

  const row = (label: React.ReactNode, { up, minutes }: OrderTotals, strong: boolean) => (
    <tr className={strong ? "font-bold" : ""}>
      <th scope="row" className="text-left font-[inherit]">{label}</th>
      <td className="text-right">↑{up}m</td>
      <td className="text-right">약 {minutes}분</td>
    </tr>
  );

  return (
    <section className="card" data-testid="elevation-card">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="section-title mb-1!">{title}</h2>
        {climb && (
          <p data-testid="climb-total" className="text-[13px] font-medium">
            {climb}
          </p>
        )}
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block h-auto w-full select-none" role="group" aria-label="방문 순서대로의 해발 그래프" onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(t)} y2={y(t)} stroke="#e5e7eb" strokeWidth="1" />
            <text x={LEFT - 5} y={y(t) + 3.5} textAnchor="end" fontSize="10" fill="#4b5563">
              {t}m
            </text>
          </g>
        ))}
        {segments.map(({ from, a, b }) => (
          <polygon key={from.order} points={`${a[0]},${TOP + PLOT_H} ${a.join()} ${b.join()} ${b[0]},${TOP + PLOT_H}`} fill={color} opacity="0.1" />
        ))}
        {segments.map(({ from, to, a, b }) => (
          <line key={from.order} data-climb={to.walkedUp ? "" : undefined} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth={to.walkedUp ? 4.5 : 1.5} strokeLinecap="round" />
        ))}
        {plainHeights && (
          <polyline data-testid="plain-line" points={plainHeights.map((h, i) => `${x(i)},${y(h)}`).join(" ")} fill="none" stroke={PLAIN} strokeWidth="1.8" strokeDasharray="5 4" />
        )}
        {focused && <line x1={x(focused.order)} x2={x(focused.order)} y1={TOP} y2={TOP + PLOT_H} stroke="#111827" strokeWidth="1" strokeDasharray="3 2" />}
        {points.map((p) => {
          if (p.height === null) return null;
          const on = p === focused;
          const shape = p.id === "origin" ? <rect x={x(p.order) - 3.5} y={y(p.height) - 3.5} width="7" height="7" fill="#111827" /> : <circle cx={x(p.order)} cy={y(p.height)} r={on ? 5.5 : 3} fill={on ? "#111827" : color} stroke="white" strokeWidth={on ? 2 : 1} />;
          return (
            <g key={p.order}>
              {shape}
              {p.rise !== undefined && !p.walkedUp && (
                <text x={x(p.order)} y={y(p.height) - 7} textAnchor="middle" fontSize="10" fill="#111827">
                  ▲
                </text>
              )}
            </g>
          );
        })}
        {points.map(
          (p) =>
            labels.has(p.order) && (
              <text key={p.order} x={x(p.order)} y={HEIGHT - 6} textAnchor="middle" fontSize="10.5" fontWeight={p === focused ? 700 : 400} fill={p === focused ? "#111827" : "#4b5563"}>
                {p.id === "origin" ? "출" : p.order}
              </text>
            ),
        )}
        {/* 누르는 자리는 점보다 크게: 점마다 그래프 높이 전체의 세로 띠 */}
        {points.map((p) => (
          <rect
            key={p.order}
            data-testid={`graph-point-${p.order}`}
            x={x(p.order) - spacing / 2}
            y="0"
            width={spacing}
            height={HEIGHT}
            fill="transparent"
            className="cursor-pointer"
            role="button"
            tabIndex={0}
            aria-pressed={p === focused}
            aria-label={`${name(p)}, ${value(p)}`}
            onPointerEnter={(e) => e.pointerType === "mouse" && setHover(p.order)}
            // 마우스로 눌렀을 때는 초점 테두리를 남기지 않는다 (키보드로 옮겨 다닐 때만 보인다)
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggle(p)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              toggle(p);
            }}
          />
        ))}
      </svg>
      {compare && plainHeights && (
        <div data-testid="order-compare" className="mb-2">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-xs text-muted">
                <th scope="col" className="text-left font-normal">순서</th>
                <th scope="col" className="text-right font-normal">걸어서 오름</th>
                <th scope="col" className="text-right font-normal">이동</th>
              </tr>
            </thead>
            <tbody>
              {row(<><Stroke color={color} />높은 곳 먼저</>, compare.high, true)}
              {row(<><Stroke color={PLAIN} dashed />오르막 안 따짐</>, compare.plain, false)}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-muted">둘 다 직선거리 어림이에요. 가로는 방문 순서라, 같은 번호라도 필지는 다를 수 있어요.</p>
        </div>
      )}
      {compare && !plainHeights && (
        <p data-testid="order-same" className="mb-2 text-xs text-muted">오르막을 따지지 않아도 같은 순서예요.</p>
      )}
      <p data-testid="graph-read" aria-live="polite" className="min-h-[2lh] text-[13px] break-keep">
        {read ? (
          <>
            <strong>{name(read)}</strong> · {value(read)}
          </>
        ) : (
          <span className="text-muted">그래프나 지도의 번호를 누르면 양쪽에서 함께 진해져요.</span>
        )}
      </p>
      <p className="mt-1 text-xs text-muted">
        가로는 방문 순서예요. 필지 높이만 곧게 이었어요(길 중간의 오르내림은 몰라요).
        {points.some((p) => p.walkedUp) && " 굵은 선은 걸어서 10m 이상 오르는 구간이에요."}
        {points.some((p) => p.rise !== undefined && !p.walkedUp) && " ▲는 차에서 내려 10m 이상 걸어 오르는 필지예요."}
        {" "}높이 자료: SRTM (U.S. Geological Survey)
      </p>
    </section>
  );
}
