"use client";

import { useEffect, useState } from "react";
import { downloadRouteExcel } from "@/lib/client/exportExcel";
import type { RoutePlan } from "@/lib/core/route";
import type { SurveyRecords } from "@/lib/core/survey";
import type { Parcel, RouteSettings } from "@/lib/core/types";

const MESSAGE_MS = 6000;

// Design Ref: §7.3 결과 탭 옆 — [엑셀 내려받기]. 파일은 브라우저에서만 만든다.
export default function ExportButton({
  settings,
  plan,
  parcels,
  records,
  excluded,
  checking,
  onDownloaded,
}: {
  settings: RouteSettings;
  plan: RoutePlan;
  parcels: Parcel[];
  /** 조사 완료라서 이번 계산에서 뺀 필지 (엑셀 맨 아래에 기록과 함께 적는다) */
  excluded: Parcel[];
  records: SurveyRecords;
  /** 새 구간을 길찾기로 확인하는 중이면 true: 확인 중인 값이 섞인 채 받지 않게 막는다 */
  checking: boolean;
  /** 내려받기가 끝났을 때 (그 시점의 기록을 "저장함"으로 기억하게 한다) */
  onDownloaded: (records: SurveyRecords) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [message]);

  async function onClick() {
    setBusy(true);
    setMessage("");
    try {
      const name = await downloadRouteExcel(settings, plan, parcels, records, excluded);
      onDownloaded(records);
      setMessage(`${name} 파일을 내려받았어요.`);
    } catch {
      setMessage("엑셀 파일을 만들지 못했어요. 잠시 뒤 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        data-testid="export-excel"
        aria-label={busy ? "엑셀 만드는 중" : "엑셀 내려받기"}
        onClick={onClick}
        disabled={busy || checking || (plan.orderIds.length === 0 && excluded.length === 0)}
        className="btn btn-primary whitespace-nowrap max-md:px-2.5"
      >
        {/* 휴대폰 폭은 짧은 이름 그대로(탭 줄이 넘치지 않게, 만드는 동안은 흐려진다) */}
        <span className="md:hidden">엑셀</span>
        <span className="max-md:hidden">{busy ? "만드는 중…" : "엑셀 내려받기"}</span>
      </button>
      {/* 안내는 줄 높이를 늘리지 않게 아래에 겹쳐 띄운다 (지도 크기가 바뀌면 안 된다) */}
      {message && (
        <p role="status" aria-live="polite" className="absolute right-0 top-full z-40 mt-2 w-max max-w-[80vw] rounded-lg border border-line-strong bg-white px-3 py-2 text-xs shadow-lg">
          {message}
        </p>
      )}
    </div>
  );
}
