// Design Ref: §8.8 업무용 폰 QR 둘째 장 — 필지 수 · 방향에서 칸 · 줄 · QR 크기를 정하는 순수 계산 (플랜 25, 단위 mm)

import type { NavStop } from "./navLink";
import { PAPER, type Orientation } from "./printLayout";

/** QR 한 변의 크기: 한 장에 들어가는 가장 큰 것을 쓴다 (2026-12-17 사용자: 30곳은 찍어 본 22mm) */
const QR_SIZES_MM = [32, 27, 22];
/** 옆 QR과 띄우는 거리의 최소 */
export const QR_GAP_MM = 12;
/** 한 칸에서 QR 위의 번호 · 주소 두 줄이 차지하는 높이 */
export const QR_CELL_TEXT_MM = 11;
const HEADER_MM = 14;
const HEADER_GAP_MM = 2;
const FOOTER_MM = 6;

export type QrSheetLayout = {
  cols: number;
  rows: number;
  qrMm: number;
  /** 칸 안의 번호 · 주소 줄의 너비 (QR은 그 왼쪽 끝에 맞춘다) */
  textMm: number;
  cellMm: { width: number; height: number };
  gridMm: { width: number; height: number };
  /** 머리(아래 틈 포함) · 꼬리의 높이 */
  headerMm: number;
  footerMm: number;
};

/** count(1~30곳)가 한 장에 들어가는 가장 큰 QR과, 그 크기에서 QR 사이의 가장 좁은 간격이 가장 넓은 칸 나누기 */
export function qrSheetLayout(count: number, orientation: Orientation): QrSheetLayout {
  const page = PAPER[orientation];
  const headerMm = HEADER_MM + HEADER_GAP_MM;
  const gridMm = { width: page.width, height: page.height - headerMm - FOOTER_MM };
  for (const qrMm of QR_SIZES_MM) {
    const maxCols = Math.floor(gridMm.width / (qrMm + QR_GAP_MM));
    let best: { cols: number; rows: number; gap: number } | null = null;
    for (let cols = 1; cols <= maxCols; cols++) {
      const rows = Math.ceil(Math.max(1, count) / cols);
      const height = gridMm.height / rows;
      if (height < qrMm + QR_CELL_TEXT_MM) continue;
      const gap = Math.min(gridMm.width / cols - qrMm, height - qrMm);
      if (!best || gap > best.gap) best = { cols, rows, gap };
    }
    if (best) {
      const cellMm = { width: gridMm.width / best.cols, height: gridMm.height / best.rows };
      return { cols: best.cols, rows: best.rows, qrMm, textMm: Math.min(cellMm.width - 2, qrMm + 10), cellMm, gridMm, headerMm, footerMm: FOOTER_MM };
    }
  }
  throw new Error(`한 장에 담을 수 없는 필지 수예요: ${count}`);
}

/** 칸의 번호 옆에 적는 걷기 표시. 걸어 들어가는 필지만: 거리를 모르면 'P', 차 세우는 곳을 못 찾았으면 'P 모름'(QR은 필지로 안내한다) */
export function qrWalkLabel(stop: NavStop): string {
  if (!stop.walk) return "";
  if (!stop.park) return "P 모름";
  return stop.walkMeters === undefined ? "P" : `P 도보 ${stop.walkMeters}m`;
}
