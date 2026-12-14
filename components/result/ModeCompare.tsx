"use client";

// Design Ref: §3.3 이동 수단 비교 (플랜 08-1) — 지금 수단 카드, 누를 때만 계산하는 다른 수단 카드, 총 소요 시간 막대, [이 수단으로 보기]
// 계산과 상태는 Workspace가 들고 있고, 여기서는 받은 값을 그리기만 한다.

import { MODE_LABELS } from "@/lib/core/settings";
import { barPercents, straightOrderNote, type CardSummary } from "@/lib/core/modeCompare";
import { formatClock, formatDuration } from "@/lib/core/route";
import type { TravelMode } from "@/lib/core/types";

export type CompareCard = {
  mode: TravelMode;
  /** current = 지금 보는 결과, saved = 계산해 둔 결과, none = 아직 계산 안 함, loading = 계산 중 */
  status: "current" | "saved" | "none" | "loading";
  summary: CardSummary | null;
  /** 계산하면 쓸 길찾기 횟수의 어림 */
  calls: number;
  /** 바꾸기 전에 보던 결과가 카드로 남은 것 */
  kept: boolean;
};

const STATUS_TEXT = { current: "지금 보는 결과", saved: "계산해 둔 결과", none: "아직 계산 안 함", loading: "계산 중" } as const;

function endTimes(summary: CardSummary): string {
  return summary.endMinutes.map((m, i) => (summary.days > 1 ? `${i + 1}일차 ${formatClock(m)}` : formatClock(m))).join(" · ");
}

function Rows({ mode, summary }: { mode: TravelMode; summary: CardSummary }) {
  const rows: [string, string][] = [
    ["끝나는 시각", endTimes(summary)],
    ["이동 거리", `${summary.km}km`],
    ...(mode === "transit" ? ([["환승", `${summary.transfers}회 (합계)`], ["도보 구간", `${summary.walkLegs}곳`]] as [string, string][]) : []),
    ["추정값", `${summary.estimatedLegs}구간`],
    ...(mode === "car" && summary.roadEndParcels > 0 ? ([["걸어서", `도로 끝에서 ${summary.roadEndParcels}곳`]] as [string, string][]) : []),
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd data-testid={`compare-${mode}-${k}`}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function ModeCompare({
  cards,
  checking,
  note,
  error,
  onCompute,
  onUse,
}: {
  cards: CompareCard[];
  /** 지금 결과에 확인 중인 구간이 있으면 끝난 뒤에 비교한다 */
  checking: boolean;
  /** [이 수단으로 보기] 뒤의 안내 */
  note: string;
  error: string;
  onCompute: (mode: TravelMode) => void;
  onUse: (mode: TravelMode) => void;
}) {
  const percents = barPercents(cards.map((c) => c.summary?.totalMinutes ?? null));
  const calculating = cards.some((c) => c.status === "loading");

  return (
    <div data-testid="compare" className="space-y-3">
      <p className="text-[13px] text-zinc-700">
        위 조건 그대로 다른 수단으로도 계산해 비교해요. 길찾기 하루 한도를 아끼려고 <strong>[계산해 보기]를 누를 때만</strong> 계산해요.
      </p>

      {note && (
        <p data-testid="compare-note" role="status" className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[13px] text-blue-900">
          {note}
        </p>
      )}
      {error && (
        <p data-testid="compare-error" role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] text-red-800">
          {error}
        </p>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-4">
        {cards.map((c) => (
          <section key={c.mode} data-testid={`compare-card-${c.mode}`} data-status={c.status} aria-label={MODE_LABELS[c.mode]} className={`card flex flex-col gap-3 ${c.status === "current" ? "border-2 border-ink!" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-bold">{MODE_LABELS[c.mode]}</h3>
              <span className={c.status === "current" ? "rounded-full bg-ink px-2.5 py-0.5 text-xs text-white" : "text-xs text-muted"}>{STATUS_TEXT[c.status]}</span>
            </div>

            {c.summary ? (
              <>
                <p data-testid={`compare-total-${c.mode}`} className="text-[28px] font-bold leading-tight">
                  {formatDuration(c.summary.totalMinutes)}
                </p>
                <Rows mode={c.mode} summary={c.summary} />
                {c.mode !== "car" && <p className="rounded-lg bg-zinc-100 px-2.5 py-2 text-xs text-zinc-700">{straightOrderNote(c.summary)}</p>}
                {c.kept && c.status !== "current" && <p data-testid={`compare-kept-${c.mode}`} className="rounded-lg bg-zinc-100 px-2.5 py-2 text-xs text-zinc-700">바꾸기 전 결과 그대로예요. 손으로 바꾼 순서도 들어 있어요.</p>}
                {c.status === "saved" && (
                  <button type="button" data-testid={`compare-use-${c.mode}`} aria-label={`이 수단으로 보기 — ${MODE_LABELS[c.mode]}`} disabled={checking} onClick={() => onUse(c.mode)} className="btn btn-primary mt-auto w-full">
                    이 수단으로 보기
                  </button>
                )}
              </>
            ) : (
              <>
                <p className="text-[28px] font-bold leading-tight text-zinc-500">{c.status === "loading" ? <span role="status">계산 중…</span> : "—"}</p>
                <div className="space-y-1">
                  <p className="text-[13px] text-zinc-700">
                    {c.status === "loading" ? `길찾기 ${c.calls}회를 묻고 있어요.` : <>길찾기를 <strong>약 {c.calls}회</strong> 써요.</>}
                  </p>
                  <p className="text-[11px] text-zinc-500">참고: 하루 한도 1,000회는 직원 모두 함께 써요.</p>
                </div>
                <button type="button" data-testid={`compare-calc-${c.mode}`} disabled={checking || calculating} onClick={() => onCompute(c.mode)} className="btn mt-auto w-full border-ink! font-bold">
                  {checking ? "확인이 끝나면 눌러요" : c.status === "loading" ? "계산 중…" : "계산해 보기"}
                </button>
              </>
            )}
          </section>
        ))}
      </div>

      <section aria-label="총 소요 시간 비교" className="card space-y-3">
        <h3 className="text-[15px] font-bold">
          총 소요 시간 <span className="font-normal text-muted">(조사 시간 포함 · 계산한 수단끼리 비교해요)</span>
        </h3>
        <div className="grid grid-cols-[72px_1fr_96px] items-center gap-x-3 gap-y-3 text-[13px]">
          {cards.map((c, i) => (
            <div key={c.mode} className="contents">
              <span>{MODE_LABELS[c.mode]}</span>
              {c.summary ? (
                <>
                  <span className="block h-[18px] rounded bg-zinc-100">
                    <span data-testid={`compare-bar-${c.mode}`} className={`block h-full rounded ${c.status === "current" ? "bg-ink" : "bg-zinc-500"}`} style={{ width: `${percents[i]}%` }} />
                  </span>
                  <span className="text-right font-bold">{formatDuration(c.summary.totalMinutes)}</span>
                </>
              ) : (
                <>
                  <span className="block h-[18px] rounded border border-dashed border-zinc-400" />
                  <span className="text-right text-muted">{c.status === "loading" ? "계산 중" : "계산 안 함"}</span>
                </>
              )}
            </div>
          ))}
        </div>
        <p className="text-xs text-muted">진한 막대가 지금 보는 결과예요.</p>
      </section>
    </div>
  );
}
