import MapLegend from "@/components/map/MapLegend";
import ElevationCard from "@/components/result/ElevationCard";
import { pendingLegCount } from "@/lib/core/legMemory";
import { compareOrders } from "@/lib/core/orderCompare";
import { addDaysToDate, formatClock, formatDuration, highFirstNotice, PARCELS_PER_DAY, type RoutePlan } from "@/lib/core/route";
import { END_MODE_LABELS, MODE_LABELS } from "@/lib/core/settings";
import { climbText, climbTotals, graphPoints, legClimbs, type Heights } from "@/lib/core/terrain";
import { DAY_COLORS, MODE_COLORS, type LegendItem } from "@/lib/core/mapDrawing";
import { planChecks, planEndMinutes, planKm, summarizePlans } from "@/lib/core/summary";
import type { Parcel, RouteSettings } from "@/lib/core/types";

const shortDate = (date: string) => date.slice(5).replace("-", "/");

// Design Ref: §7.3 ③ 결과 · 내보내기 패널 — 설정 요약, 총 소요 시간, 날짜별 요약, 확인할 것
export default function ResultOverview({
  settings,
  plan,
  days,
  dayIndex,
  parcels,
  excludedCount,
  stale,
  unsaved,
  refreshing,
  onEditSettings,
  onSelectDay,
  hiddenDays,
  onShowDay,
  legend,
  zonesShown,
  parkingShown,
  heightsShown,
  heights,
  focusId,
  onFocus,
  showArrows,
  onShowArrows,
  onSplit,
  onMerge,
}: {
  /** 결과를 만들 때의 설정 (날짜는 첫날) */
  settings: RouteSettings;
  /** 나누기 전 전체 동선 */
  plan: RoutePlan;
  /** 여러 날로 나눈 경우 일차별 동선 (나누지 않았으면 null) */
  days: RoutePlan[] | null;
  dayIndex: number;
  parcels: Parcel[];
  excludedCount: number;
  stale: boolean;
  unsaved: boolean;
  refreshing: boolean;
  onEditSettings: () => void;
  onSelectDay: (index: number) => void;
  /** 지도에서 꺼 둔 일차 */
  hiddenDays: number[];
  onShowDay: (index: number, shown: boolean) => void;
  /** 지도에 그린 선 모양 */
  legend: LegendItem[];
  /** 지도에 날짜 구역 · 차 세우는 곳을 그렸는지 */
  zonesShown: boolean;
  parkingShown: boolean;
  /** 지도 번호 아래에 해발이 보이는지 */
  heightsShown: boolean;
  /** 받아 둔 해발 (좌표 → m) */
  heights: Heights;
  /** 지도와 그래프에서 함께 진해진 지점 */
  focusId: string | null;
  onFocus: (id: string | null) => void;
  showArrows: boolean;
  onShowArrows: (shown: boolean) => void;
  onSplit: () => void;
  onMerge: () => void;
}) {
  const plans = days ?? [plan];
  const sum = summarizePlans(plans);
  const pending = pendingLegCount({ plan, days });
  const checks = planChecks(plans);
  const byId = new Map(parcels.map((p) => [p.id, p]));
  const dayName = (day: number) => (days ? `${day + 1}일차 ` : "");
  const estimatedByDay = plans.map((_, day) => checks.flatMap((c) => (c.kind === "estimated" && c.day === day ? [c.order === null ? "돌아오는 길" : `${c.order}번`] : [])));
  const roadEnds = checks.flatMap((c) => (c.kind === "roadEnd" ? [c] : []));
  const checkCount = checks.length;
  const highFirst = highFirstNotice(plan, days);
  const extraMinutes = highFirst && "extraMinutes" in highFirst ? highFirst.extraMinutes : null;
  const climbOf = (p: RoutePlan) => climbText(climbTotals(legClimbs(settings, p, parcels, heights)));
  // 그래프는 고른 일차. 지도에서 다른 날의 번호를 누르면 그날을 따라간다
  const focusDay = focusId === null ? -1 : plans.findIndex((p) => p.orderIds.includes(focusId));
  const graphDay = focusDay >= 0 ? focusDay : days ? dayIndex : 0;
  const points = graphPoints(settings, plans[graphDay], parcels, heights);
  // 나눈 동선은 비교 탭에서 날마다 새로 계산한 날만 비교할 것이 있다
  const compare = compareOrders(settings, plans[graphDay], parcels, heights);
  const graphShown = points.filter((p) => p.id !== "origin" && p.height !== null).length > 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip border-ink! bg-ink! font-bold text-white">{MODE_LABELS[settings.mode]}</span>
        <span className="chip">
          출발 {settings.origin.address} {settings.departTime}
        </span>
        <span className="chip">{END_MODE_LABELS[settings.endMode]}</span>
        <span className="chip">필지당 조사 {settings.inspectMinutes}분</span>
        <button type="button" data-testid="edit-settings" onClick={onEditSettings} className="btn btn-link">
          설정 바꾸기
        </button>
      </div>

      {stale && (
        <p role="status" className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          ⚠ 설정을 바꿨어요. 아래 결과는 이전 설정({MODE_LABELS[settings.mode]} · {settings.date} · {settings.departTime} 출발 · 필지당 {settings.inspectMinutes}분)으로 만든 거예요.
          &apos;설정 바꾸기&apos;에서 &apos;동선 만들기&apos;를 다시 눌러 주세요.
        </p>
      )}

      {sum.parcels === 0 ? (
        <p className="card text-muted">
          {excludedCount > 0 ? "고른 필지가 모두 '조사 완료'라서 계산할 필지가 없어요. 순서표에서 완료 표시를 풀 수 있어요." : "계산할 필지가 없어요."}
        </p>
      ) : (
        <>
          <section className="card space-y-1">
            <p className="text-[13px] text-muted">
              {MODE_LABELS[settings.mode]} · {days ? `${days.length}일 합계 · ` : `${settings.date} · `}
              {sum.parcels}필지
            </p>
            <p data-testid="route-total" className="text-[28px] font-bold leading-tight">
              총 {formatDuration(sum.totalMinutes)}
              {pending > 0 && (
                <span data-testid="checking-legs" role="status" className="ml-2 text-xs font-medium text-muted">
                  {pending}구간 확인 중
                </span>
              )}
            </p>
            <p className="text-[13px] text-muted">
              이동 {formatDuration(sum.travelMinutes)} ({sum.km.toFixed(1)}km) + 조사 {formatDuration(sum.inspectMinutes)}
              {sum.estimatedLegs > 0 && ` · 추정값 ${sum.estimatedLegs}구간 포함`}
            </p>
            {!days && (
              <p className="text-[13px] text-muted">
                {plan.returnMinutes !== undefined ? "출발지 복귀" : "조사 끝"} 예정 {formatClock(planEndMinutes(plan, settings.inspectMinutes))}
              </p>
            )}
            {extraMinutes !== null && (
              <p data-testid="high-first-note" className="text-[13px] font-medium">
                높은 곳 먼저로 정한 순서예요 ·{" "}
                {extraMinutes > 0 ? `오르막을 따지지 않은 순서보다 이동 약 ${formatDuration(extraMinutes)} 더` : "오르막을 따지지 않은 순서와 이동 시간이 같아요"}
                <span className="font-normal text-muted"> (직선거리 어림)</span>
              </p>
            )}
          </section>

          {highFirst && "skipped" in highFirst && (
            <p data-testid="high-first-skipped" role="status" className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              ⚠ 높이 자료를 받지 못해 &apos;높은 곳 먼저&apos; 없이 만들었어요. 잠시 뒤 &apos;설정 바꾸기&apos;에서 &apos;동선 만들기&apos;를 다시 눌러 주세요.
            </p>
          )}

          {days ? (
            <section className="card space-y-2">
              <h2 className="section-title">날짜별 보기</h2>
              <div role="tablist" aria-label="일차 선택" className="space-y-2">
                {days.map((d, i) => (
                  <div key={i} className="flex items-stretch gap-1">
                    <label className="flex min-h-(--tap) min-w-(--tap) cursor-pointer items-center justify-center">
                      <input
                        type="checkbox"
                        data-testid={`day-visible-${i + 1}`}
                        checked={!hiddenDays.includes(i)}
                        onChange={(e) => onShowDay(i, e.target.checked)}
                        aria-label={`${i + 1}일차 지도에 보이기`}
                        style={{ accentColor: DAY_COLORS[i % DAY_COLORS.length] }}
                      />
                    </label>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={i === dayIndex}
                      onClick={() => onSelectDay(i)}
                      className={`btn min-w-0 flex-1 flex-col items-start! gap-0! py-2 text-left ${i === dayIndex ? "border-2! border-ink!" : ""}`}
                    >
                      <span className="flex items-center gap-2 font-bold">
                        <span aria-hidden className="inline-block w-5 border-t-4" style={{ borderColor: DAY_COLORS[i % DAY_COLORS.length] }} />
                        {i + 1}일차 · {shortDate(addDaysToDate(settings.date, i))} · {d.orderIds.length}곳
                      </span>
                      <span className="text-xs text-muted">
                        {formatClock(d.departMinutes)} → {formatClock(planEndMinutes(d, settings.inspectMinutes))} · {formatDuration(d.totalMinutes)} · {planKm(d).toFixed(1)}km
                      </span>
                      {climbOf(d) && <span className="text-xs text-muted">{climbOf(d)}</span>}
                    </button>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted">
                전체 {extraMinutes === null ? "최단 " : ""}순서를 하루 {PARCELS_PER_DAY}곳씩 끊었어요. 하루마다 출발지에서 시작하고, 조사 날짜부터 하루씩 이어서 잡았어요(주말도 건너뛰지 않아요).
                지도에는 체크한 날을 모두 보여 주고, 순서표 · 엑셀 · 인쇄는 지금 고른 일차 기준이에요.
              </p>
              <button type="button" onClick={onMerge} disabled={refreshing} className="btn">
                하나로 합치기
              </button>
            </section>
          ) : (
            plan.orderIds.length > PARCELS_PER_DAY && (
              <section className="card space-y-2">
                <p className="text-[13px]">
                  필지가 {plan.orderIds.length}곳이에요. 하루에 {PARCELS_PER_DAY}곳씩 나누면 {Math.ceil(plan.orderIds.length / PARCELS_PER_DAY)}일 일정이 돼요.
                </p>
                <button type="button" onClick={onSplit} disabled={refreshing} className="btn">
                  여러 날로 나누기
                </button>
              </section>
            )
          )}

          {graphShown && (
            <ElevationCard
              title={`${days ? `높낮이 · ${graphDay + 1}일차` : "높낮이"}${compare?.plainHeights ? " · 순서 비교" : ""}`}
              compare={compare}
              climb={climbOf(plans[graphDay])}
              points={points}
              color={days ? DAY_COLORS[graphDay % DAY_COLORS.length] : MODE_COLORS[settings.mode]}
              addressOf={(id) => byId.get(id)?.address ?? ""}
              focusId={focusId}
              onFocus={onFocus}
            />
          )}

          <section className="card">
            <h2 className="section-title">지도 표시</h2>
            <MapLegend items={legend} color={days ? "#374151" : MODE_COLORS[settings.mode]} split={!!days} zones={zonesShown} parking={parkingShown} heights={heightsShown} />
            <label className="flex min-h-(--tap) cursor-pointer items-center gap-2 text-[13px]">
              <input type="checkbox" data-testid="show-arrows" checked={showArrows} onChange={(e) => onShowArrows(e.target.checked)} />
              진행 방향 화살표
            </label>
          </section>

          {checkCount > 0 && (
            <section aria-label="확인할 것" className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
              <h2 className="font-bold">확인할 것 {checkCount}건</h2>
              {estimatedByDay.map(
                (orders, day) =>
                  orders.length > 0 && (
                    <p key={day}>
                      {dayName(day)}
                      {orders.join(", ")}: 가는 길을 찾지 못해 직선거리로 계산했어요(추정값). 실제 시간은 다를 수 있어요.
                    </p>
                  ),
              )}
              {roadEnds.map((c) => (
                <p key={`${c.day}-${c.order}`}>
                  {dayName(c.day)}
                  {c.order}번 {byId.get(plans[c.day].orderIds[c.order - 1])?.address}: 차는 도로 끝까지만 가요.
                  {c.meters !== undefined ? ` 필지까지 약 ${c.meters}m를 걸어야 해요.` : " 걸어서 가야 해요."}
                </p>
              ))}
            </section>
          )}
        </>
      )}

      {unsaved && (
        <p role="note" className="text-xs text-red-700">
          ⚠ 아직 엑셀로 내려받지 않은 조사 기록이 있어요. 창을 닫으면 사라져요.
        </p>
      )}
    </div>
  );
}
