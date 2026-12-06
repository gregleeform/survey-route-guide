"use client";

// Design Ref: §3.4 내비 앱으로 보내기 — PC 결과 화면의 작은 창. 하루 동선 링크를 QR과 [링크 복사]로 휴대폰에 옮긴다 (주소 담음)

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import QrCode from "@/components/QrCode";
import { navDayTitle, type NavDay } from "@/lib/core/navLink";

export default function NavSendDialog({ day, link, split, onClose }: {
  /** 보내는 하루 동선 */
  day: NavDay;
  /** `https://…/go#v1.…` */
  link: string;
  /** 여러 날로 나눈 동선인지 ("지금 고른 날이에요"를 붙인다) */
  split: boolean;
  onClose: () => void;
}) {
  const [copy, setCopy] = useState<"done" | "failed" | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const walkCount = day.stops.filter((s) => s.walk).length;

  // 모달: 인쇄 미리보기와 같다 — 뒤 화면을 잠그고(inert) 포커스를 안으로, Esc로 닫고, 닫으면 연 단추로 돌아간다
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

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopy("done");
    } catch {
      // 클립보드를 못 쓰면 링크 칸을 골라 두어 Ctrl+C로 복사하게 한다
      inputRef.current?.select();
      setCopy("failed");
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/45 p-3">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="nav-send-title"
        data-testid="nav-send-dialog"
        className="flex max-h-full w-full max-w-[640px] flex-col gap-4 overflow-y-auto rounded-xl bg-white p-6 outline-none"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h2 id="nav-send-title" className="text-xl leading-7 font-bold">
              휴대폰 내비로 보내기
            </h2>
            <p className="text-sm text-[var(--muted)]">
              {navDayTitle(day)} · 자차 {day.stops.length}곳{split ? " — 지금 고른 날이에요" : ""}
            </p>
          </div>
          <button type="button" data-testid="nav-send-close" onClick={onClose} className="btn">
            닫기
          </button>
        </div>

        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
          <div className="border border-[var(--line)]">
            <QrCode text={link} size="260px" label="이 날의 내비 목록을 휴대폰으로 여는 QR" testId="nav-send-qr" />
          </div>
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm leading-[21px]">
            <li>휴대폰 카메라로 QR을 찍어요.</li>
            <li>처음이면 접속 코드를 넣어요. 그날 목록이 열려요.</li>
            <li>
              [길안내]를 누르면 <strong>카카오내비 · 네이버 지도</strong>가 열리고, 카플레이 · 안드로이드 오토 화면에 떠요.
            </li>
            <li className="text-[var(--muted)]">
              {walkCount > 0 ? `걸어 들어가는 필지 ${walkCount}곳은 차 세우는 곳으로 안내해요. ` : ""}출발지는 담지 않아요(출발은 휴대폰의 지금 위치).
            </li>
          </ol>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="nav-send-link" className="text-xs font-bold text-gray-700">
            링크
          </label>
          <div className="flex gap-2">
            <input
              ref={inputRef}
              id="nav-send-link"
              data-testid="nav-send-link"
              readOnly
              value={link}
              onFocus={(e) => e.currentTarget.select()}
              className="field min-w-0 flex-1 bg-gray-50 text-[13px] text-[var(--muted)]"
            />
            <button type="button" data-testid="nav-send-copy" onClick={copyLink} className="btn btn-primary shrink-0 px-4 text-sm">
              링크 복사
            </button>
          </div>
          <p role="status" className="min-h-[18px] text-xs leading-[18px]">
            {copy === "done" && <span className="font-bold text-green-800">복사했어요.</span>}
            {copy === "failed" && <span className="font-bold text-red-700">복사하지 못했어요. 링크 칸을 골라 두었으니 Ctrl+C로 복사해 주세요.</span>}
          </p>
          <p className="text-xs leading-[18px] text-orange-800">
            링크에 그날 필지 주소가 담겨 있어요. <strong>본인에게만</strong> 보내세요(카카오톡 &lsquo;나에게&rsquo; 등).
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
