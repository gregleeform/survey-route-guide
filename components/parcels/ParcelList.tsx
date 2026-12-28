import { MAX_PARCELS_PER_ROUTE, type Parcel } from "@/lib/core/types";

// Design Ref: §7.3 ② 필지 고르기 — 위치를 찾은 필지를 체크박스로 골라 동선에 넣는다 (최대 30필지)
export default function ParcelList({
  parcels,
  selectedIds,
  notice,
  onToggle,
  onSelectAll,
  onClearSelection,
  onDeleteSelected,
  onRepick,
  pickingId,
}: {
  parcels: Parcel[];
  selectedIds: string[];
  notice: string;
  onToggle: (id: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  /** 선택한 필지를 목록에서 삭제 (확인은 부르는 쪽에서) */
  onDeleteSelected: () => void;
  onRepick: (id: string) => void;
  pickingId: string | null;
}) {
  const located = parcels.filter((p) => p.coord);
  const selected = new Set(selectedIds);

  if (parcels.length === 0) {
    return (
      <>
        <h2 id="sec-pick" className="section-title">필지 고르기</h2>
        <p className="text-sm text-zinc-600">목록을 올리거나 저장한 묶음을 불러오면 필지가 여기에 나와요.</p>
      </>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <h2 id="sec-pick" className="text-[15px] font-bold">필지 고르기</h2>
          <p className="text-xs text-muted">
            <span aria-live="polite">
              선택 <strong data-testid="selected-count">{selectedIds.length}/{MAX_PARCELS_PER_ROUTE}</strong>
            </span>{" "}
            · 모두 <strong data-testid="located-count">{located.length}곳</strong>
          </p>
        </div>
        <button type="button" data-testid="select-all" aria-label="전체선택" onClick={onSelectAll} disabled={located.length === 0} className="btn">
          전체
        </button>
        <button type="button" aria-label="선택 해제" onClick={onClearSelection} disabled={selectedIds.length === 0} className="btn">
          해제
        </button>
        <button
          type="button"
          aria-label="선택 삭제"
          onClick={onDeleteSelected}
          disabled={selectedIds.length === 0 || pickingId !== null}
          className="btn btn-danger"
        >
          삭제
        </button>
      </div>

      {notice && (
        <p role="alert" className="text-xs text-amber-800">{notice}</p>
      )}

      {/* PC에서는 동선 설정이 함께 보이고 남는 높이까지만 늘어난다 */}
      <ul data-testid="parcel-list" className="max-h-[260px] divide-y divide-line overflow-y-auto text-[13px] md:max-h-[max(178px,calc(100dvh-735px))]">
        {located.map((p) => (
          <li key={p.id} className="flex items-center gap-2">
            <input
              id={`sel-${p.id}`}
              type="checkbox"
              checked={selected.has(p.id)}
              onChange={() => onToggle(p.id)}
            />
            <label htmlFor={`sel-${p.id}`} className="flex min-h-(--tap) flex-1 cursor-pointer flex-wrap items-center gap-x-1">
              {p.address}{" "}
              <span className="text-zinc-600">
                {p.rowNumbers.length > 0
                  ? `(${p.rowNumbers.join(", ")}번째 줄${p.rowNumbers.length > 1 ? " — 합침" : ""})`
                  : "(묶음에서 불러옴)"}
              </span>
            </label>
            {p.coordSource === "manual" && (
              <span className="shrink-0">
                <span className="rounded bg-gray-100 px-1 text-xs">직접 찍음</span>
                <button
                  type="button"
                  onClick={() => onRepick(p.id)}
                  disabled={p.id === pickingId}
                  className="btn btn-link"
                >
                  {p.id === pickingId ? "찍는 중…" : "다시 찍기"}
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
