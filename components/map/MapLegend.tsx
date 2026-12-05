"use client";

import { useState } from "react";

// Design Ref: §7.3 지도 범례 — 지도 위에 겹쳐 띄운다. 휴대폰 폭에서는 지도를 가리지 않게 접어 두고 눌러 펼친다.
export default function MapLegend({ color }: { color: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="no-print absolute bottom-6 left-3 z-10 flex flex-col items-start gap-2">
      <div data-testid="legend" className={`${open ? "block" : "hidden"} rounded-lg border border-line-strong bg-white/95 px-3 py-2 text-xs shadow md:block`}>
        <p className="mb-1 font-bold">경로 (순서대로 직선 연결)</p>
        <p className="flex items-center gap-2">
          <span className="inline-block w-8 border-t-4" style={{ borderColor: color }} />
          길찾기 결과로 계산한 구간
        </p>
        <p className="flex items-center gap-2">
          <span className="inline-block w-8 border-t-4 border-dashed opacity-60" style={{ borderColor: color }} />
          추정값 구간
        </p>
        <p className="mt-1 text-muted">마커의 숫자는 방문 순서예요. 빨간 마커는 출발지예요.</p>
      </div>
      <button type="button" data-testid="legend-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="btn shadow md:hidden">
        {open ? "범례 닫기" : "범례"}
      </button>
    </div>
  );
}
