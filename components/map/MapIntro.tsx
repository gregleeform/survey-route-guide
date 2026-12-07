"use client";

// Design Ref: §7.3 첫 화면 안내 — 목록이 비었을 때 지도 위에 띄우는 소개 카드 (pilji의 지도 소개와 같은 방식)
// 지도 위에 겹쳐 띄울 뿐이라 지도 상자 크기를 바꾸지 않는다. 카드가 받는 것은 × 와 사용법 링크뿐이고, 글자 위를 눌러도 지도가 눌린다.
// 보일지 말지(빈 목록 · 지도 탭 · 위치 찍는 중이 아님 · 닫지 않음)는 Workspace가 정한다.

export default function MapIntro({ onClose }: { onClose: () => void }) {
  return (
    <div data-testid="map-intro" className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
      <div role="note" aria-label="앱 소개" className="relative w-[min(360px,100%)] rounded-xl border border-line-strong bg-white/95 px-5 pb-4 pt-4 text-center text-[13.5px] leading-relaxed text-gray-700 shadow-lg [word-break:keep-all] max-md:px-3 max-md:pb-3 max-md:pt-3 max-md:text-xs">
        <button
          type="button"
          data-testid="map-intro-close"
          aria-label="소개 닫기"
          onClick={onClose}
          className="pointer-events-auto absolute right-0 top-0 flex size-11 items-center justify-center text-xl text-muted hover:text-ink"
        >
          ×
        </button>
        <p className="mx-6 mb-1.5 text-[15px] font-bold leading-snug text-ink max-md:text-sm">엑셀 필지 목록을 올리면 짧게 다닐 수 있는 방문 순서를 추천해요</p>
        <p>지도와 순서표로 보고, 순서를 바로 바꿀 수 있어요</p>
        <p>A4 인쇄 · 엑셀 · 휴대폰 내비로 현장에 가져가요</p>
        <a
          href="/guide"
          target="_blank"
          rel="noopener"
          data-testid="map-intro-guide"
          className="btn pointer-events-auto mt-1.5 rounded-full text-[13px] max-md:min-h-11"
        >
          사용법 보기 ↗<span className="sr-only"> (새 탭)</span>
        </a>
      </div>
    </div>
  );
}
