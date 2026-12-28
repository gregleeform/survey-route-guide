import { useState } from "react";
import { kakaoDirectionsUrl } from "@/lib/core/kakaoLink";
import { legRideTexts } from "@/lib/core/transitText";
import { formatClock, formatDuration, type RoutePlan } from "@/lib/core/route";
import { planEndMinutes } from "@/lib/core/summary";
import { END_MODE_LABELS, MODE_LABELS } from "@/lib/core/settings";
import {
  getRecord,
  MAX_MEMO_LENGTH,
  MAX_USAGE_LENGTH,
  MEMO_PRIVACY_NOTICE,
  USAGE_SUGGESTIONS,
  type SurveyRecord,
  type SurveyRecords,
} from "@/lib/core/survey";
import type { Parcel, RouteSettings } from "@/lib/core/types";

// 조사 기록 입력 칸 3개 (조사 완료 체크, 이용 현황, 메모)
function RecordCells({
  address,
  record,
  onChange,
}: {
  address: string;
  record: SurveyRecord;
  onChange: (change: Partial<Omit<SurveyRecord, "parcelId">>) => void;
}) {
  const input = "field field-cell";
  return (
    <>
      <td className="py-1 pr-2">
        <label className="flex min-h-(--tap-cell) min-w-(--tap-cell) items-center">
          <input
            type="checkbox"
            checked={record.done}
            onChange={(e) => onChange({ done: e.target.checked })}
            aria-label={`${address} 조사 완료`}
          />
        </label>
      </td>
      <td className="py-1 pr-2">
        <input
          type="text"
          list="usage-suggestions"
          value={record.usage}
          maxLength={MAX_USAGE_LENGTH}
          onChange={(e) => onChange({ usage: e.target.value })}
          aria-label={`${address} 이용 현황`}
          className={input}
        />
      </td>
      <td className="py-1">
        <input
          type="text"
          value={record.memo}
          maxLength={MAX_MEMO_LENGTH}
          onChange={(e) => onChange({ memo: e.target.value })}
          aria-label={`${address} 메모`}
          className={input}
        />
      </td>
    </>
  );
}

// Design Ref: §7.3 결과 탭 — 순서표: 총 소요 시간, 안내, 방문 순서표(순번·다음 필지까지 거리·시간), 추정값 표시. 인쇄하는 것도 이 부품이다
export default function ResultPanel({
  settings,
  plan,
  parcels,
  excluded,
  notice,
  records,
  onRecordChange,
  onMove,
  days,
  stale,
}: {
  settings: RouteSettings;
  plan: RoutePlan;
  parcels: Parcel[];
  /** "조사 완료"라서 이번 계산에서 뺀 필지 */
  excluded: Parcel[];
  /** 길찾기 결과를 못 써서 직선거리로 계산했다면 그 이유 (아니면 빈 글자) */
  notice: string;
  /** 조사 기록 (필지 id → 기록) */
  records: SurveyRecords;
  onRecordChange: (parcelId: string, change: Partial<Omit<SurveyRecord, "parcelId">>) => void;
  /** 방문 순서에서 from번째 필지를 to번째 자리로 옮긴다 (0부터, 출발지 줄 제외) */
  onMove: (from: number, to: number) => void;
  /** 여러 날로 나눈 경우: 지금 보는 일차(0부터)와 전체 날 수 (나누지 않았으면 null) */
  days: { index: number; count: number } | null;
  /** 결과를 만든 뒤 설정을 바꿨으면 true (아래 결과가 이전 설정 기준임을 알린다) */
  stale: boolean;
}) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const byId = new Map(parcels.map((p) => [p.id, p]));
  const pending = plan.legs.filter((l) => l.pending).length;
  const parcelCount = plan.orderIds.length;
  const endClock = planEndMinutes(plan, settings.inspectMinutes);

  /** i번째 방문 필지로 가는 길찾기 링크 (앞 지점이나 이 필지의 위치를 모르면 없음) */
  function directionsFor(i: number): string | undefined {
    const to = byId.get(plan.orderIds[i]);
    const before = i === 0 ? undefined : byId.get(plan.orderIds[i - 1]);
    const from = i === 0 ? { name: "출발지", coord: settings.origin.coord } : before?.coord ? { name: before.address, coord: before.coord } : undefined;
    if (!to?.coord || !from) return undefined;
    return kakaoDirectionsUrl(settings.mode, from, { name: to.address, coord: to.coord });
  }

  // 표의 한 줄 = "이 지점에서 다음 지점까지". 0번 줄은 출발지, 1~n번 줄은 방문할 필지
  const rows = [
    {
      key: "origin",
      order: 0,
      label: `출발지 · ${settings.origin.address}`,
      clock: `${formatClock(plan.departMinutes)} 출발`,
      leg: plan.legs[0],
      arrival: undefined as (typeof plan.legs)[number] | undefined,
      note: undefined as string | undefined,
      directionsUrl: undefined as string | undefined,
    },
    ...plan.orderIds.map((id, i) => ({
      key: id,
      order: i + 1,
      label: byId.get(id)?.address ?? id,
      clock: `${formatClock(plan.arrivalMinutes[i])} 도착`,
      leg: plan.legs[i + 1],
      /** 이 필지에 도착하는 구간 (도로 끝에서 도보 이동이 필요한지는 도착 구간에 담겨 있다) */
      arrival: plan.legs[i],
      note: i === parcelCount - 1 && plan.legs[i + 1] ? "→ 출발지로 돌아오기" : undefined,
      /** 바로 앞 지점(출발지 또는 앞 필지)에서 이 필지까지의 카카오맵 길찾기 링크 */
      directionsUrl: directionsFor(i),
    })),
  ];

  return (
    <div className="space-y-3 text-sm" aria-live="polite">
      {stale && (
        <p role="status" className="rounded border border-amber-500 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
          ⚠ 설정을 바꿨어요. 아래 결과는 이전 설정({MODE_LABELS[settings.mode]} · {settings.date} · {settings.departTime} 출발 · 필지당 {settings.inspectMinutes}분)으로 만든 거예요.
          바뀐 설정으로 보려면 &apos;② 고르기 · 설정&apos;에서 &apos;동선 만들기&apos;를 다시 눌러 주세요.
        </p>
      )}

      {parcelCount > 0 && (
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <p className="text-base font-semibold">
          총 {formatDuration(plan.totalMinutes)}
          <span className="ml-2 text-xs font-normal text-zinc-600">
            (이동 {formatDuration(plan.travelMinutes)} + 조사 {formatDuration(plan.inspectMinutes)})
          </span>
          {pending > 0 && (
            <span data-testid="table-checking-legs" role="status" className="ml-2 text-xs font-normal text-zinc-600">
              {pending}구간 확인 중
            </span>
          )}
        </p>
        <p className="text-xs text-zinc-600 dark:text-zinc-600">
          {days && `${days.index + 1}일차 / 총 ${days.count}일 · `}{settings.date} · {MODE_LABELS[settings.mode]} · {END_MODE_LABELS[settings.endMode]} · 필지당 {settings.inspectMinutes}분
        </p>
        <p className="text-xs text-zinc-600 dark:text-zinc-600">
          {plan.returnMinutes !== undefined ? "출발지 복귀" : "조사 끝"} 예정 {formatClock(endClock)}
        </p>
      </div>
      )}

      {plan.legs.length > 0 && plan.estimatedLegCount === plan.legs.length && (
        <p role="note" className="rounded border border-amber-400 bg-amber-50 px-3 py-2 text-xs dark:bg-amber-950/30">
          <strong>⚠ 추정값</strong> — {notice} 직선거리(×1.3)와 평균 속도로 계산했어요. 실제 시간과 거리는 다를 수 있어요.
        </p>
      )}
      {plan.estimatedLegCount > 0 && plan.estimatedLegCount < plan.legs.length && (
        <p role="note" className="rounded border border-amber-400 bg-amber-50 px-3 py-2 text-xs dark:bg-amber-950/30">
          <strong>⚠ 일부 추정값</strong> — {plan.legs.length}개 구간 중 {plan.estimatedLegCount}개는 길찾기 결과를 얻지 못해 직선거리로 추정했어요. 표의 &apos;추정값&apos; 표시를 확인해 주세요.
        </p>
      )}
      {plan.legs.length > 0 && plan.estimatedLegCount < plan.legs.length && settings.mode === "car" && (
        <p className="text-xs text-zinc-600">
          카카오 길찾기 기준이에요. 시간은 지금의 교통 상황 기준이고, 조사 날짜·출발 시각의 교통 상황은 반영하지 않았어요.
        </p>
      )}
      {plan.legs.length > 0 && plan.estimatedLegCount < plan.legs.length && settings.mode === "transit" && (
        <p className="text-xs text-zinc-600">
          방문 순서는 직선거리로 정했고, 구간별 시간(걷는 시간·환승 포함)과 환승 횟수는 카카오 대중교통 길찾기로 확인했어요.
          지금 운행 중인 노선 기준이고, 조사 날짜·출발 시각의 운행 시간표는 반영하지 않았어요.
        </p>
      )}
      {plan.legs.length > 0 && plan.estimatedLegCount < plan.legs.length && settings.mode === "walk" && (
        <p className="text-xs text-zinc-600">
          방문 순서는 직선거리로 어림해 정했고, 구간별 걷는 시간과 거리는 카카오 도보 길찾기로 확인했어요.
        </p>
      )}
      {plan.legs.length > 0 && plan.estimatedLegCount === plan.legs.length && settings.mode !== "car" && (
        <p className="text-xs text-zinc-600">방문 순서는 직선거리로 어림해 정했어요.</p>
      )}
      {plan.manual ? (
        <p className="text-xs text-zinc-600 dark:text-zinc-600">
          방문 순서를 직접 바꿨어요. 최단 순서가 아닐 수 있고, 시각과 총 소요 시간은 바꾼 순서로 다시 계산했어요.
        </p>
      ) : (
        !plan.exact && !(plan.highFirst && !plan.highFirst.skipped) && <p className="text-xs text-zinc-600">필지가 13곳 이상이라 최단에 가까운 순서로 계산했어요. (최단이 아닐 수 있어요)</p>
      )}

      {plan.legs.some((l) => l.roadEndWalk) && (
        <p role="note" className="rounded border border-orange-300 bg-orange-50 px-3 py-2 text-xs dark:bg-orange-950/30">
          <strong>도로 끝에서 도보 이동 필요</strong> — 표시된 필지는 차가 들어갈 수 있는 도로 끝까지의 시간만 계산했어요.
          도로 끝에서 필지까지 걷는 시간은 포함하지 않았어요.
        </p>
      )}

      {parcelCount === 0 ? (
        <p className="text-zinc-600">
          {excluded.length > 0
            ? "고른 필지가 모두 '조사 완료'라서 계산할 필지가 없어요. 다시 조사할 필지는 아래에서 완료 표시를 풀어 주세요."
            : "계산할 필지가 없어요."}
        </p>
      ) : (
        <div className="card overflow-x-auto">
          <p className="no-print mb-1 text-xs text-zinc-600">{MEMO_PRIVACY_NOTICE}</p>
          <datalist id="usage-suggestions">
            {USAGE_SUGGESTIONS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <table className="w-full min-w-[60rem] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-300 dark:border-zinc-700">
                <th className="no-print w-28 py-1 pr-1 font-medium">순서 바꾸기</th>
                <th className="w-12 py-1 pr-2 font-medium">순번</th>
                <th className="min-w-52 py-1 pr-2 font-medium">지번 주소</th>
                <th className="w-20 py-1 pr-2 font-medium">시각</th>
                <th className="w-16 py-1 pr-2 text-right font-medium">다음까지 (km)</th>
                <th className="w-16 py-1 pr-2 text-right font-medium">다음까지 (분)</th>
                {settings.mode === "transit" && <th className="w-14 py-1 pr-2 text-right font-medium">환승</th>}
                {settings.mode === "transit" && <th className="w-64 py-1 pr-2 font-medium">이용 노선</th>}
                <th className="w-24 py-1 pr-2 font-medium">표시</th>
                <th className="w-14 py-1 pr-2 font-medium">조사 완료</th>
                <th className="w-28 py-1 pr-2 font-medium">이용 현황</th>
                <th className="w-36 py-1 font-medium">메모</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.key}
                  data-testid="route-row"
                  className={`border-b border-zinc-200 align-middle dark:border-zinc-800 ${
                    row.order > 0 && dragOver === row.order - 1 && dragFrom !== null && dragFrom !== row.order - 1 ? "bg-gray-100" : ""
                  }`}
                  draggable={row.order > 0}
                  onDragStart={(e) => {
                    if (row.order === 0) return;
                    // 입력 칸 안에서 글자를 끌어 선택하는 동작은 순서 바꾸기로 보지 않는다
                    if ((e.target as HTMLElement).closest("input")) {
                      e.preventDefault();
                      return;
                    }
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", String(row.order - 1));
                    setDragFrom(row.order - 1);
                  }}
                  onDragOver={(e) => {
                    if (dragFrom === null || row.order === 0) return;
                    e.preventDefault();
                    setDragOver(row.order - 1);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragFrom !== null && row.order > 0 && dragFrom !== row.order - 1) onMove(dragFrom, row.order - 1);
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                  onDragEnd={() => {
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                >
                  <td className="no-print py-1 pr-1 whitespace-nowrap">
                    {row.order > 0 && (
                      <>
                        <span aria-hidden className="mr-1 cursor-grab select-none text-zinc-600" title="끌어서 순서 바꾸기">⠿</span>
                        <button
                          type="button"
                          onClick={() => onMove(row.order - 1, row.order - 2)}
                          disabled={row.order === 1}
                          aria-label={`${row.label} 한 칸 위로`}
                          className="btn btn-move"
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          onClick={() => onMove(row.order - 1, row.order)}
                          disabled={row.order === parcelCount}
                          aria-label={`${row.label} 한 칸 아래로`}
                          className="btn btn-move ml-1"
                        >
                          ▼
                        </button>
                      </>
                    )}
                  </td>
                  <td className="py-1 pr-2">{row.order === 0 ? "0" : row.order}</td>
                  <td className="py-1 pr-2 break-keep">
                    {row.directionsUrl ? (
                      <a
                        href={row.directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="카카오맵에서 이 필지까지 길찾기 열기"
                        className="inline-flex min-h-(--tap-cell) items-center underline decoration-dotted underline-offset-2 hover:decoration-solid"
                      >
                        {row.label}
                      </a>
                    ) : (
                      row.label
                    )}
                    {row.note && <span className="ml-1 text-zinc-600">{row.note}</span>}
                  </td>
                  <td className="py-1 pr-2 text-zinc-600 dark:text-zinc-600">{row.clock}</td>
                  <td className="py-1 pr-2 text-right">{row.leg ? row.leg.distanceKm.toFixed(1) : "-"}</td>
                  <td className="py-1 pr-2 text-right">{row.leg ? row.leg.minutes : "-"}</td>
                  {settings.mode === "transit" && (
                    <td className="py-1 pr-2 text-right">{row.leg?.transfers !== undefined ? `${row.leg.transfers}회` : "-"}</td>
                  )}
                  {settings.mode === "transit" && (
                    <td className="py-1 pr-2 text-xs">
                      {legRideTexts(row.leg).length > 0 ? (
                        <ul className="space-y-0.5">
                          {legRideTexts(row.leg).map((text, i) => (
                            <li key={i}>{text}</li>
                          ))}
                        </ul>
                      ) : (
                        "-"
                      )}
                    </td>
                  )}
                  <td className="space-x-1 py-1 pr-2">
                    {row.arrival?.roadEndWalk && (
                      <span data-testid="badge-road-end" className="rounded bg-orange-100 px-1 text-orange-800 dark:bg-orange-900 dark:text-orange-200">
                        도로 끝에서 도보 이동 필요
                        {row.arrival.roadEndMeters !== undefined && ` (약 ${row.arrival.roadEndMeters}m)`}
                      </span>
                    )}
                    {row.leg?.walkFallback && (
                      <span className="rounded bg-sky-100 px-1 text-sky-800 dark:bg-sky-900 dark:text-sky-200">도보 구간</span>
                    )}
                    {row.leg?.farWalk && (
                      <span data-testid="badge-far-walk" className="rounded bg-purple-100 px-1 text-purple-800">걷기엔 멀어요</span>
                    )}
                    {row.leg?.estimated && (
                      <span data-testid="badge-estimated" className="rounded bg-amber-100 px-1 text-amber-800 dark:bg-amber-900 dark:text-amber-200">추정값</span>
                    )}
                  </td>
                  {row.order === 0 ? (
                    <td colSpan={3} className="py-1 text-zinc-600">-</td>
                  ) : (
                    <RecordCells
                      address={row.label}
                      record={getRecord(records, row.key)}
                      onChange={(change) => onRecordChange(row.key, change)}
                    />
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {excluded.length > 0 && (
        <div className="no-print overflow-x-auto">
          <h3 className="mb-1 text-xs font-semibold">조사 완료로 계산에서 뺀 필지 ({excluded.length}곳)</h3>
          <p className="mb-1 text-xs text-zinc-600">
            완료 표시를 풀고 &apos;동선 만들기&apos;를 다시 누르면 이 필지도 다시 계산에 들어가요. 입력한 기록은 그대로 남아 있어요.
          </p>
          <table className="w-full min-w-[40rem] border-collapse text-left text-xs">
            <tbody>
              {excluded.map((p) => (
                <tr key={p.id} className="border-b border-zinc-200 align-top dark:border-zinc-800">
                  <td className="py-1 pr-2">{p.address}</td>
                  <RecordCells address={p.address} record={getRecord(records, p.id)} onChange={(change) => onRecordChange(p.id, change)} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
