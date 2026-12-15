/** 펼치고 접는 단추의 꺾쇠. 접혀 있으면 side 방향(아래 ∨ 또는 오른쪽 >)을 가리킨다 */
export default function Chevron({ open, side = false }: { open: boolean; side?: boolean }) {
  const turn = side ? (open ? "" : "-rotate-90") : open ? "rotate-180" : "";
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className={`shrink-0 ${turn}`}>
      <path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
