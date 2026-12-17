import QrCode from "@/components/QrCode";
import { printNaverUrl, type NavDay } from "@/lib/core/navLink";
import { fitAddress, PAPER, type Orientation } from "@/lib/core/printLayout";
import { qrSheetLayout, qrWalkLabel } from "@/lib/core/printQrSheet";

const mm = (v: number) => `${v}mm`;
const PT_MM = 25.4 / 72;
const ADDRESS_PT = 9;

// Design Ref: §3.3 · 3.4 · 8.8 업무용 폰 QR 둘째 장 — 필지마다 번호 · 짧은 주소 · 네이버 지도 앱 QR. 크기는 mm로 정해 화면 미리보기와 종이가 같다
export default function PrintQrSheet({
  orientation,
  nav,
  day,
  appname,
}: {
  orientation: Orientation;
  /** 그날의 필지 (순서표와 같은 번호 · 짧은 주소 · 차 세우는 곳) */
  nav: NavDay;
  /** 나눴으면 인쇄하는 일차와 전체 날 수 */
  day: { index: number; count: number } | null;
  /** 네이버 지도 앱 주소의 appname (사이트 주소, 휴대폰 목록과 같다) */
  appname: string;
}) {
  const paper = PAPER[orientation];
  const layout = qrSheetLayout(nav.stops.length, orientation);
  const units = (layout.textMm - 0.5) / (ADDRESS_PT * PT_MM);
  return (
    <div data-testid="print-qr-sheet" className="print-sheet flex flex-col overflow-hidden bg-white text-black" style={{ width: mm(paper.width), height: mm(paper.height), lineHeight: 1.2 }}>
      <header className="flex shrink-0 items-start justify-between gap-[6mm] overflow-hidden whitespace-nowrap border-b-2 border-black" style={{ height: mm(layout.headerMm - 2), marginBottom: mm(2) }}>
        <div className="min-w-0">
          <p className="truncate font-bold" style={{ fontSize: "12pt" }}>
            업무용 폰 QR (네이버 지도 앱) · {day ? `${day.index + 1}일차(${day.count}일 중) · ` : ""}
            {nav.date} · {nav.stops.length}필지
          </p>
          <p className="truncate" style={{ fontSize: "9pt" }}>
            {nav.prefix ? `주소의 앞부분: ${nav.prefix}` : ""}
          </p>
        </div>
        <p className="shrink-0 text-right" style={{ fontSize: "8.5pt", lineHeight: 1.45 }}>
          <strong>갤럭시 기본 카메라로 한 곳씩 찍으세요</strong>
          <br />
          옆 QR이 잡히면 손으로 가려요
        </p>
      </header>

      <div className="grid shrink-0" style={{ height: mm(layout.gridMm.height), gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))` }}>
        {nav.stops.map((stop) => {
          const link = printNaverUrl(stop, appname);
          const walk = qrWalkLabel(stop);
          return (
            <div key={stop.order} data-testid="qr-cell" data-link={link} className="flex flex-col items-center justify-center overflow-hidden" style={{ gap: mm(0.5) }}>
              {/* 'P' 표시는 자기 번호 바로 옆에: 오른쪽 끝으로 밀면 옆 칸 번호의 것으로 읽힌다 */}
              <div className="flex items-center gap-[2mm] whitespace-nowrap" style={{ width: mm(layout.textMm) }}>
                <strong data-testid="qr-order" style={{ fontSize: "15pt", lineHeight: 1.1 }}>
                  {stop.order}
                </strong>
                {walk && (
                  <span data-testid="qr-walk" className="rounded-sm border border-black px-[1mm] font-bold" style={{ fontSize: "7.5pt" }}>
                    {walk}
                  </span>
                )}
              </div>
              <div data-testid="qr-address" className="overflow-hidden whitespace-nowrap" style={{ width: mm(layout.textMm), fontSize: `${ADDRESS_PT}pt`, lineHeight: 1.3 }}>
                {fitAddress(stop.name, units)}
              </div>
              <div style={{ width: mm(layout.textMm) }}>
                {/* 둘레의 흰 칸만큼 당겨 검은 칸이 글자의 왼쪽 끝에 맞게 */}
                <div style={{ marginLeft: mm(-0.8), width: mm(layout.qrMm) }}>
                  <QrCode text={link} size={mm(layout.qrMm)} label={`${stop.order}번 네이버 지도 QR`} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <footer className="shrink-0 overflow-hidden whitespace-nowrap" style={{ height: mm(layout.footerMm), fontSize: "7.5pt" }}>
        번호는 순서표와 같아요 · P: 차 세우는 곳으로 안내하고, 거기서 필지까지 걸어요
      </footer>
    </div>
  );
}
