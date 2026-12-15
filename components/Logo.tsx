// Design Ref: §7.7 로고 — '표지판 속 ㄹ'. 원본은 docs/images/logo.svg(64칸), 아이콘 파일(app/icon.svg 등)도 같은 그림이다.
// 제목 옆에 두는 꾸밈이라 화면 낭독기에는 읽히지 않게 한다(이름은 옆의 제목 글이 말한다). 머리 높이를 바꾸지 않게 크기만 받는다.

export default function Logo({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg data-testid="logo" aria-hidden="true" width={size} height={size} viewBox="0 0 64 64" className={`shrink-0 ${className ?? ""}`}>
      <rect width="64" height="64" rx="14" fill="#ffffff" />
      <rect x=".75" y=".75" width="62.5" height="62.5" rx="13" fill="none" stroke="#d1d5db" strokeWidth="1.5" />
      <rect x="20" y="42" width="7" height="18" fill="#111827" />
      <path d="M6 8 H44 L58 26 L44 44 H6 Z" fill="#1d4ed8" />
      <polyline points="14,15 36,15 36,26 14,26 14,37 36,37" fill="none" stroke="#ffffff" strokeWidth="4.6" strokeLinejoin="miter" strokeLinecap="square" />
    </svg>
  );
}
