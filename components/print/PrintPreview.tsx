"use client";

// Design Ref: §8.8 A4 한 장 인쇄 — 가로 · 세로를 고르는 미리보기. 종이 크기의 지도를 화면에 먼저 그려 타일을 다 받은 뒤 인쇄한다
// (인쇄 순간에 지도 크기를 바꾸면 타일이 덜 받아진 채 찍힌다). 결과를 다른 곳에 옮겨 담지 않는다.

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import KakaoMap from "@/components/map/KakaoMap";
import PrintKeymap from "@/components/print/PrintKeymap";
import PrintQrSheet from "@/components/print/PrintQrSheet";
import PrintSheet from "@/components/print/PrintSheet";
import { exportBaseName } from "@/lib/core/exportRows";
import { daysDrawing, routeDrawing, type Bounds } from "@/lib/core/mapDrawing";
import { DEFAULT_VIEWS } from "@/lib/core/mapFocus";
import { printKeymap } from "@/lib/core/printKeymap";
import { A4, MARGIN_MM, printLayout, type Orientation } from "@/lib/core/printLayout";
import { navDayFromPlan, paperNavLink } from "@/lib/core/navLink";
import type { RoutePlan } from "@/lib/core/route";
import { graphPoints, legClimbs, type Heights } from "@/lib/core/terrain";
import type { SurveyRecords } from "@/lib/core/survey";
import type { Parcel, RouteSettings } from "@/lib/core/types";

const PX_PER_MM = 96 / 25.4;
/** 인쇄 지도의 번호 · 출발지 크기 비율: 곳 수와 상관없이 (DESIGN 3.3) */
const PAPER_LABEL_SCALE = 0.85;
const NOTHING = () => {};
const PAPER_VIEWS = { ...DEFAULT_VIEWS, zones: false };

export default function PrintPreview({
  settings,
  plan,
  parcels,
  color,
  day,
  records,
  excludedCount,
  heights,
  onClose,
}: {
  /** 인쇄하는 날의 설정(그날의 조사 날짜)과 계획 */
  settings: RouteSettings;
  plan: RoutePlan;
  parcels: Parcel[];
  /** 지도의 선 · 번호 색 */
  color: string;
  /** 나눴으면 인쇄하는 일차와 전체 날 수 */
  day: { index: number; count: number } | null;
  records: SurveyRecords;
  excludedCount: number;
  /** 받아 둔 해발 (좌표 → m): 아래의 고도 띠와 종이 QR의 오르막 높이에 쓴다 */
  heights: Heights;
  onClose: () => void;
}) {
  // 처음은 가로 · 일반 지도. 고른 것은 기억하지 않는다
  const [orientation, setOrientation] = useState<Orientation>("landscape");
  const [sky, setSky] = useState(false);
  /** 지도를 다시 만드는 조건 (방향 · 지도 종류): 이것이 바뀌면 타일을 다시 받는다 */
  const shape = `${orientation}-${sky ? "sky" : "road"}`;
  /** 지도를 다 받았을 때의 확대 수준 (화면 1px이 몇 m)과 보이는 범위 */
  const [ready, setReady] = useState<{ shape: string; mpp: number; view: Bounds; missing: boolean } | null>(null);
  const [keymapReady, setKeymapReady] = useState<{ shape: string; missing: boolean } | null>(null);
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  useEffect(() => {
    const resize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  // 모달: 열면 포커스를 안으로 옮기고 뒤 화면은 잠근다(inert — Tab · 화면 낭독기가 가지 않는다). Esc로도 닫고, 닫으면 열기 전 자리로 돌려보낸다
  const dialogRef = useRef<HTMLDivElement>(null);
  const escape = useEffectEvent((e: KeyboardEvent) => e.key === "Escape" && onClose());
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const behind = document.querySelector(".print-root");
    behind?.setAttribute("inert", "");
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => escape(e);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      behind?.removeAttribute("inert");
      opener?.focus();
    };
  }, []);

  // 브라우저는 PDF로 저장할 때의 파일 이름을 화면 제목에서 가져온다: 열려 있는 동안만 엑셀과 같은 이름으로 바꾼다
  const fileName = exportBaseName(settings);
  useEffect(() => {
    const title = document.title;
    document.title = fileName;
    return () => {
      document.title = title;
    };
  }, [fileName]);

  const dayParcels = useMemo(() => parcels.filter((p) => plan.orderIds.includes(p.id)), [parcels, plan]);
  const drawing = useMemo(() => daysDrawing(settings, [plan], dayParcels, { color, topDay: 0, hiddenDays: [] }), [settings, plan, dayParcels, color]);
  const onReady = useCallback((mpp: number, view: Bounds, missing: boolean) => setReady({ shape, mpp, view, missing }), [shape]);
  const onKeymapReady = useCallback((missing: boolean) => setKeymapReady({ shape, missing }), [shape]);
  /** 지도를 다시 맞추기 시작했다(지도 칸이 바뀜 등): 지난 축척 · 범위로는 인쇄하지 않는다 */
  const onStale = useCallback(() => {
    setReady(null);
    setKeymapReady(null);
  }, []);
  const big = ready?.shape === shape ? ready : null;
  const mpp = big?.mpp ?? null;
  // 첫 구간을 1번에서 출발지 쪽으로 (인쇄 지도의 '출발지' 표시)
  const firstLeg = useMemo(
    () => routeDrawing(settings, plan, dayParcels).segments.flatMap((s) => (s.leg === 0 && s.kind !== "walk" ? s.points : [])).reverse(),
    [settings, plan, dayParcels],
  );

  // 자차의 그날 필지 (내비에 넘길 목적지). 머리의 하루치 QR과 업무용 폰 QR 둘째 장이 쓴다
  const nav = useMemo(() => (settings.mode === "car" && plan.orderIds.length > 0 ? navDayFromPlan(settings, plan, parcels, day, heights) : null), [settings, plan, parcels, day, heights]);
  // 자차는 머리에 내비 목록 QR. 종이 QR은 주소를 빼고 담는다(촘촘하면 휴대폰 카메라로 읽기 어렵다, DESIGN 3.4)
  const qrLink = useMemo(() => (nav ? paperNavLink(window.location.origin, nav) : null), [nav]);
  /** 업무용 폰 QR 둘째 장도 인쇄 (자차만, 열 때는 늘 꺼짐, 플랜 25) */
  const [phoneQr, setPhoneQr] = useState(false);
  // 필지 해발을 하나라도 알면 종이 아래에 고도 띠를 넣는다
  const elevation = useMemo(() => {
    const points = graphPoints(settings, plan, parcels, heights);
    return points.some((p) => p.id !== "origin" && p.height !== null) ? points : null;
  }, [settings, plan, parcels, heights]);
  const climbs = useMemo(() => legClimbs(settings, plan, parcels, heights), [settings, plan, parcels, heights]);
  const layout = printLayout(plan.orderIds.length, orientation, qrLink !== null, elevation !== null);
  const paper = A4[orientation];
  // 출발지가 멀면 큰 지도는 필지에 맞추고 전체 동선은 작은 지도로 (지도 칸의 테두리 1mm를 뺀 크기로 정한다)
  const { width: mapWidth, height: mapHeight } = layout.map;
  const keymap = useMemo(() => printKeymap(drawing.points, drawing.near, { width: mapWidth, height: mapHeight - 1 }, drawing.between), [drawing, mapWidth, mapHeight]);
  const prepared = mpp !== null && (!keymap || keymapReady?.shape === shape);
  /** 30초가 지나도 타일을 다 못 받은 지도가 있다 */
  const missing = prepared && (!!big?.missing || (!!keymap && !!keymapReady?.missing));
  /** 방향이나 지도 종류를 바꾸면 지도를 다시 만든다 */
  const choose = (o: Orientation) => {
    if (o === orientation) return;
    onStale();
    setOrientation(o);
  };
  const chooseSky = (next: boolean) => {
    if (next === sky) return;
    onStale();
    setSky(next);
  };
  // 미리보기는 여백까지 포함한 A4 종이를 창에 맞게 줄여 보여 준다 (인쇄할 때는 원래 크기이고 여백은 @page가 넣는다)
  const scale = Math.min(1, (viewport.width - 24) / (paper.width * PX_PER_MM), (viewport.height - (nav ? 170 : 90)) / (paper.height * PX_PER_MM));
  /** 미리보기의 A4 한 장: 창에 맞게 줄여 보여 주고, 인쇄할 때는 원래 크기 */
  const page = (children: ReactNode, className = "") => (
    <div className={`print-frame mx-auto overflow-hidden bg-white shadow-xl ${className}`} style={{ width: paper.width * PX_PER_MM * scale, height: paper.height * PX_PER_MM * scale }}>
      <div className="print-scale origin-top-left" style={{ transform: `scale(${scale})`, width: `${paper.width}mm`, height: `${paper.height}mm`, padding: `${MARGIN_MM}mm` }}>
        {children}
      </div>
    </div>
  );

  return createPortal(
    <div ref={dialogRef} tabIndex={-1} className="print-preview fixed inset-0 z-50 flex flex-col bg-neutral-700 outline-none" role="dialog" aria-modal="true" aria-label="인쇄 미리보기">
      <style>{`@page { size: A4 ${orientation}; margin: ${MARGIN_MM}mm; }`}</style>
      {/* 단추 줄은 늘 한 줄이고 글자가 바뀌지 않는다 (지도를 준비하는 동안의 안내는 아래에 겹쳐 띄운다).
          휴대폰 폭에서는 제목을 감추고(화면 낭독기에는 남긴다) 틈과 여백을 줄여 여섯 단추를 한 줄에 둔다 */}
      <div className="no-print flex shrink-0 items-center gap-2 bg-white px-3 py-2 whitespace-nowrap max-sm:gap-1 max-sm:px-1.5 max-sm:[&_.btn]:px-2">
        <strong className="mr-1 min-w-0 truncate max-sm:sr-only">인쇄 미리보기</strong>
        {(["landscape", "portrait"] as const).map((o) => (
          <button key={o} type="button" data-testid={`print-${o}`} aria-pressed={orientation === o} onClick={() => choose(o)} className={`btn ${orientation === o ? "btn-primary" : ""}`}>
            {o === "landscape" ? "가로" : "세로"}
          </button>
        ))}
        {/* 지도 종류는 한 덩어리로: 방향 단추와 헷갈리지 않고 자리도 덜 쓴다 */}
        <div role="group" aria-label="지도 종류" className="flex overflow-hidden rounded-lg border border-line-strong sm:ml-1">
          {([false, true] as const).map((isSky) => (
            <button
              key={String(isSky)}
              type="button"
              data-testid={isSky ? "print-sky" : "print-road"}
              aria-pressed={sky === isSky}
              onClick={() => chooseSky(isSky)}
              className={`min-h-[calc(var(--tap)-2px)] min-w-(--tap) px-3 max-sm:px-2 ${sky === isSky ? "bg-ink font-bold text-white" : "text-gray-700"}`}
            >
              {isSky ? "스카이뷰" : "지도"}
            </button>
          ))}
        </div>
        <button type="button" data-testid="print-run" disabled={!prepared} onClick={() => window.print()} className="btn btn-primary ml-auto">
          인쇄
        </button>
        <button type="button" data-testid="print-close" onClick={onClose} className="btn">
          닫기
        </button>
      </div>
      {/* 업무용 폰 QR: 단추 줄 아래의 따로 한 줄 (자차만) */}
      {nav && (
        <div data-testid="print-qr-option" className="no-print shrink-0 border-t border-line bg-white px-3 pb-2">
          <label className="flex min-h-(--tap) items-center gap-2 font-bold">
            <input type="checkbox" data-testid="print-qr-phone" checked={phoneQr} onChange={(e) => setPhoneQr(e.target.checked)} aria-describedby="print-qr-help" />
            업무용 폰 QR도 인쇄 (네이버 지도 앱)
          </label>
          <p id="print-qr-help" className="pl-[26px] text-[13px] leading-snug text-gray-600">
            필지마다 QR이 하나씩 있는 A4 한 장이 더 나와요. 찍으면 네이버 지도 앱이 바로 열려 그 필지까지 길을 보여줘요.
          </p>
        </div>
      )}
      {/* 확인하라는 지도를 가리지 않게, 겹쳐 띄우지 않고 한 줄을 차지한다 (지도 칸은 mm라 다시 만들지 않는다) */}
      {missing && (
        <p role="status" data-testid="print-missing" className="no-print shrink-0 border-t border-amber-600 bg-amber-100 px-3 py-1.5 text-center text-sm text-amber-900">
          지도 일부를 못 받았어요. 빈 곳이 있는지 보고 인쇄해 주세요
        </p>
      )}
      {!prepared && (
        <p role="status" data-testid="print-busy" className="no-print pointer-events-none absolute left-1/2 top-1/3 z-10 w-max max-w-[90%] -translate-x-1/2 rounded-lg bg-ink px-4 py-2 text-center text-sm text-white shadow-lg">
          지도 준비 중… 끝나면 [인쇄]가 눌려요
        </p>
      )}
      <div className="print-scroll min-h-0 flex-1 overflow-auto p-3">
        {page(
          <PrintSheet
            orientation={orientation}
            layout={layout}
            settings={settings}
            plan={plan}
            parcels={dayParcels}
            drawing={drawing}
            color={color}
            day={day}
            records={records}
            excludedCount={excludedCount}
            qrLink={qrLink}
            elevation={elevation}
            climbs={climbs}
            mpp={mpp}
            keymapShown={keymap !== null}
            map={
              <>
                <KakaoMap
                  key={`map-${shape}`}
                  parcels={dayParcels}
                  origin={settings.origin.coord}
                  route={drawing}
                  showArrows
                  selectedIds={[]}
                  onToggle={NOTHING}
                  picking={false}
                  onPick={NOTHING}
                  onSwap={NOTHING}
                  renderMenu={() => null}
                  views={PAPER_VIEWS}
                  toggles={null}
                  paper={{ onReady, onStale, cell: layout.map, labelScale: PAPER_LABEL_SCALE, keymap, firstLeg, sky }}
                />
                {keymap && big && <PrintKeymap key={`keymap-${orientation}`} keymap={keymap} drawing={drawing} origin={settings.origin.coord} view={big.view} onReady={onKeymapReady} />}
              </>
            }
          />
        )}
        {nav && phoneQr && page(<PrintQrSheet orientation={orientation} nav={nav} day={day} appname={window.location.origin} />, "print-second mt-3")}
      </div>
    </div>,
    document.body,
  );
}
