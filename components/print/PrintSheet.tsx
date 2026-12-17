import type { ReactNode } from "react";
import ElevationStrip from "@/components/print/ElevationStrip";
import QrCode from "@/components/QrCode";
import { legendItems, type DaysDrawing, type LegendItem } from "@/lib/core/mapDrawing";
import { commonPrefix, fitAddress, PAPER, PRINT_QR_MM, scaleBar, textUnits, walkTag, type Orientation, type PrintLayout } from "@/lib/core/printLayout";
import { formatClock, formatDuration, type RoutePlan } from "@/lib/core/route";
import { END_MODE_LABELS, MODE_LABELS } from "@/lib/core/settings";
import { planEndMinutes, planKm } from "@/lib/core/summary";
import { getRecord, type SurveyRecords } from "@/lib/core/survey";
import type { GraphPoint, LegClimb } from "@/lib/core/terrain";
import { legRideTexts } from "@/lib/core/transitText";
import type { Leg, Parcel, RouteSettings } from "@/lib/core/types";

const mm = (v: number) => `${v}mm`;
const PT_MM = 25.4 / 72;
const LINE_CLASS: Record<LegendItem["kind"], string> = { road: "border-solid", estimated: "border-dashed", pending: "border-dotted", walk: "border-dotted" };

// Design Ref: §8.8 종이 틀 — 머리 / 지도 칸 / 순서표 / 꼬리. 크기는 mm로 정해 화면 미리보기와 종이가 같다
export default function PrintSheet({
  orientation,
  layout,
  settings,
  plan,
  parcels,
  drawing,
  color,
  day,
  records,
  excludedCount,
  qrLink,
  elevation,
  climbs,
  mpp,
  keymapShown,
  map,
}: {
  orientation: Orientation;
  layout: PrintLayout;
  settings: RouteSettings;
  plan: RoutePlan;
  parcels: Parcel[];
  drawing: DaysDrawing;
  color: string;
  day: { index: number; count: number } | null;
  records: SurveyRecords;
  excludedCount: number;
  /** 머리 오른쪽에 넣을 내비 목록 링크(주소 뺌). 자차만, 아니면 null */
  qrLink: string | null;
  /** 아래의 고도 띠에 그릴 점. 해발을 모르면 null (layout.stripMm과 함께 정해진다) */
  elevation: GraphPoint[] | null;
  /** plan.legs와 같은 순서의 오르내림 (순서표 '도보' 표시의 ▲) */
  climbs: LegClimb[];
  /** 지도의 확대 수준 (축척 막대). 지도를 다 받기 전에는 null */
  mpp: number | null;
  /** 지도 왼쪽 위에 작은 전체 지도가 있다 (플랜 20) */
  keymapShown: boolean;
  map: ReactNode;
}) {
  const paper = PAPER[orientation];
  const landscape = orientation === "landscape";
  const transit = settings.mode === "transit";
  const byId = new Map(parcels.map((p) => [p.id, p]));
  const addresses = plan.orderIds.map((id) => byId.get(id)?.address ?? id);
  const prefix = commonPrefix(addresses);

  // 칸 너비(mm): 주소가 남은 자리를 갖는다. 대중교통의 이용 노선은 세로에서만 넣는다
  const lines = transit && !landscape;
  const cols = { order: 7, clock: 11, km: 9, min: 7, transfers: transit ? 8 : 0, lines: lines ? 50 : 0, done: 8, memo: landscape ? 22 : lines ? 24 : 55 };
  const addressMm = layout.tableWidthMm - Object.values(cols).reduce((a, b) => a + b, 0);
  const units = (addressMm - 2) / (layout.fontPt * PT_MM);

  const end = planEndMinutes(plan, settings.inspectMinutes);
  const items = legendItems(settings.mode, drawing.lines);
  const bar = mpp === null ? null : scaleBar(mpp);
  const hasWalk = plan.legs.some((l) => l.roadEndWalk);
  const hasEstimate = plan.legs.some((l) => l.estimated && !l.pending);
  const hasFarWalk = plan.legs.some((l) => l.farWalk);

  const legCells = (leg: Leg | undefined) => (
    <>
      <td className="text-right">{leg ? `${leg.farWalk ? "†" : ""}${leg.estimated && !leg.pending ? "*" : ""}${leg.distanceKm.toFixed(1)}` : "-"}</td>
      <td className="text-right">{leg ? (leg.pending ? "확인중" : leg.minutes) : "-"}</td>
      {transit && <td className="text-right">{leg?.transfers ?? "-"}</td>}
      {lines && <td className="text-ellipsis">{legRideTexts(leg).join(" → ") || "-"}</td>}
    </>
  );

  return (
    <div data-testid="print-sheet" className="print-sheet flex flex-col overflow-hidden bg-white text-black" style={{ width: mm(paper.width), height: mm(paper.height), fontSize: `${layout.fontPt}pt`, lineHeight: 1.2 }}>
      <header className="flex shrink-0 items-start justify-between gap-[4mm] overflow-hidden whitespace-nowrap border-b-2 border-black" style={{ height: mm(layout.headerMm) }}>
        <div className="min-w-0">
          <p style={{ fontSize: "12pt" }} className="truncate font-bold">
            실태조사 동선 · {day ? `${day.index + 1}일차(${day.count}일 중) · ` : ""}
            {settings.date} · {MODE_LABELS[settings.mode]} · {plan.orderIds.length}필지
          </p>
          <p className="truncate">
            출발 {formatClock(plan.departMinutes)} → {plan.returnMinutes !== undefined ? "복귀" : "조사 끝"} {formatClock(end)} · 총 {formatDuration(plan.totalMinutes)} · 이동 {planKm(plan).toFixed(1)}km
          </p>
          <p className="truncate">{prefix ? `아래 주소의 앞부분: ${prefix}` : ""}</p>
        </div>
        {qrLink && (
          <div className="flex shrink-0 items-center gap-[2.5mm]">
            <p className="text-right whitespace-normal" style={{ width: mm(40), fontSize: "8pt", lineHeight: 1.35 }}>
              <strong>휴대폰으로 찍으면 내비 목록</strong>이 열려요. 카카오내비 · 네이버 지도로 한 곳씩 안내해요.
            </p>
            <QrCode text={qrLink} size={mm(PRINT_QR_MM)} label="이 날의 내비 목록을 휴대폰으로 여는 QR" testId="print-qr" />
          </div>
        )}
      </header>

      <div className={`flex min-h-0 ${landscape ? "flex-row" : "flex-col"}`} style={{ height: mm(layout.bodyMm), gap: landscape ? mm(layout.gapMm) : 0 }}>
        <div className="shrink-0" style={{ width: mm(layout.map.width), marginTop: mm(1) }}>
          {/* contain: 지도 안의 넘치는 층(타일 · 확대해 줄인 지도)이 밖으로 새면, 두 장으로 찍을 때 Chrome이 그 폭까지 셈해 종이를 줄여 찍는다(플랜 25) */}
          <div data-testid="print-map-box" className="relative overflow-hidden border border-black [contain:strict]" style={{ width: mm(layout.map.width), height: mm(layout.map.height - 1) }}>
            {map}
            <span className="absolute right-2 top-2 z-10 flex flex-col items-center rounded border border-black bg-white px-1 font-bold leading-none" style={{ fontSize: "9pt" }}>
              ▲<span>북</span>
            </span>
          </div>
          <div data-testid="print-legend" className="flex items-center gap-3 overflow-hidden whitespace-nowrap" style={{ height: mm(layout.legendMm), fontSize: "8pt" }}>
            <span className="flex items-center gap-1">
              <span className="inline-block size-2.5 bg-black" />
              출발지
            </span>
            {items.map((item) => (
              <span key={item.kind} className="flex items-center gap-1">
                <span className={`inline-block w-5 border-t-[3px] ${LINE_CLASS[item.kind]}`} style={{ borderColor: color }} />
                {item.label}
              </span>
            ))}
            {drawing.parking.length > 0 && (
              <span>
                <strong className="rounded border border-black px-0.5">P</strong> 차 세우는 곳
              </span>
            )}
            {bar && (
              <span data-testid="print-scale" className="ml-auto flex items-center gap-1">
                <span className="inline-block h-1.5 border-x-2 border-b-2 border-black" style={{ width: bar.px }} />
                {bar.label}
              </span>
            )}
          </div>
        </div>

        <table className="h-fit shrink-0 table-fixed border-collapse [&_td]:overflow-hidden [&_td]:whitespace-nowrap [&_td]:border [&_td]:border-neutral-500 [&_td]:px-[1mm] [&_th]:border [&_th]:border-neutral-500" style={{ width: mm(layout.tableWidthMm), marginTop: mm(landscape ? 0 : layout.gapMm) }}>
          <colgroup>
            <col style={{ width: mm(cols.order) }} />
            <col style={{ width: mm(addressMm) }} />
            <col style={{ width: mm(cols.clock) }} />
            <col style={{ width: mm(cols.km) }} />
            <col style={{ width: mm(cols.min) }} />
            {transit && <col style={{ width: mm(cols.transfers) }} />}
            {lines && <col style={{ width: mm(cols.lines) }} />}
            <col style={{ width: mm(cols.done) }} />
            <col style={{ width: mm(cols.memo) }} />
          </colgroup>
          <thead>
            <tr className="bg-[#dfe5f0]" style={{ height: mm(layout.headRowMm) }}>
              {["순번", "지번 주소", "도착", "km", "분", ...(transit ? ["환승"] : []), ...(lines ? ["이용 노선"] : []), "완료", "메모"].map((h) => (
                <th key={h} className="overflow-hidden whitespace-nowrap font-bold" style={{ fontSize: "8pt" }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr data-testid="print-row" style={{ height: mm(layout.rowMm) }}>
              <td className="text-center">0</td>
              <td>출발 {fitAddress(settings.origin.address, units - 3)}</td>
              <td className="text-center">{formatClock(plan.departMinutes)}</td>
              {legCells(plan.legs[0])}
              <td />
              <td />
            </tr>
            {plan.orderIds.map((id, i) => {
              const climb = climbs[i];
              // 걸어 들어가는 필지의 거리 · 오르막 (지도에는 작은 P만)
              const walk = plan.legs[i]?.roadEndWalk ? walkTag(plan.legs[i].roadEndMeters, climb?.walked ? climb.rise : null) : "";
              const record = getRecord(records, id);
              const address = addresses[i].slice(prefix.length).trim();
              return (
                <tr key={id} data-testid="print-row" style={{ height: mm(layout.rowMm) }}>
                  <td className="text-center font-bold">{i + 1}</td>
                  <td>
                    {fitAddress(address, walk ? units - textUnits(walk) - 1.5 : units)}
                    {walk && <strong data-testid="print-walk" className="ml-1 border border-black px-0.5">{walk}</strong>}
                  </td>
                  <td className="text-center">{formatClock(plan.arrivalMinutes[i])}</td>
                  {legCells(plan.legs[i + 1])}
                  <td className="text-center">{record.done ? "✓" : ""}</td>
                  <td className="text-ellipsis">{[record.usage, record.memo].filter(Boolean).join(" · ")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {elevation && <ElevationStrip points={elevation} widthMm={paper.width} color={color} />}

      <footer className="shrink-0 overflow-hidden whitespace-nowrap" style={{ height: mm(layout.footerMm), fontSize: "7.5pt" }}>
        <p className="truncate">
          {END_MODE_LABELS[settings.endMode]} · 필지당 조사 {settings.inspectMinutes}분
          {hasWalk && " · '도보': 차로 못 감(○m는 직선거리), 걷는 시간은 빠짐"}
          {" · km · 분: 다음 지점까지"}
          {hasEstimate && " · *: 추정값(직선거리)"}
          {hasFarWalk && " · †: 걷기엔 멀어요(직선 2km 넘음)"}
          {excludedCount > 0 && ` · 조사 완료로 뺀 필지 ${excludedCount}곳`}
        </p>
        <p className="truncate">
          {settings.mode === "car" ? "카카오 길찾기 기준(만든 때의 교통 상황)" : "카카오 길찾기 기준"} · 인쇄 {new Date().toLocaleDateString("ko-KR")}
          {keymapShown && " · 왼쪽 위 작은 지도: 전체 동선"}
          {qrLink && " · 머리의 QR: 출발지 · 주소는 담지 않음(번호는 이 표와 같음)"}
        </p>
      </footer>
    </div>
  );
}
