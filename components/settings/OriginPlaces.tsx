"use client";

import { useState } from "react";
import { MAX_FAVORITE_NAME, MAX_FAVORITES, type PlaceEntry, type StoredPlaces } from "@/lib/core/places";

const smallButton = "btn";

// 출발지 ▾를 펼친 곳 — 즐겨찾기(집·회사 등), 최근 출발지, 지도에서 찍기, 등록, 모두 지우기. 기록은 이 컴퓨터의 브라우저에만 저장된다.
export default function OriginPlaces({
  places,
  canSave,
  notice,
  pickingOrigin,
  onPickOrigin,
  onSelect,
  onSaveFavorite,
  onRemoveFavorite,
  onRemoveRecent,
  onClearAll,
}: {
  places: StoredPlaces;
  /** 지금 출발지 위치가 정해져 있어 즐겨찾기로 등록할 수 있는지 */
  canSave: boolean;
  notice: string;
  pickingOrigin: boolean;
  onPickOrigin: () => void;
  onSelect: (place: PlaceEntry) => void;
  /** 등록에 성공하면 true (이름 입력칸을 닫는다) */
  onSaveFavorite: (name: string) => boolean;
  onRemoveFavorite: (id: string) => void;
  onRemoveRecent: (place: PlaceEntry) => void;
  onClearAll: () => void;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const hasAny = places.favorites.length > 0 || places.recents.length > 0;
  const heading = "text-xs font-bold text-muted";

  function save() {
    if (onSaveFavorite(name)) {
      setName("");
      setNaming(false);
    }
  }

  return (
    <div data-testid="origin-panel" className="mt-2 space-y-2 rounded-lg border border-line-strong p-2.5 shadow-md">
      {places.favorites.length > 0 && (
        <>
          <p className={heading}>즐겨찾기</p>
          <div className="flex flex-wrap gap-1" aria-label="즐겨찾기 출발지">
            {places.favorites.map((f) => (
              <span key={f.id} className="inline-flex items-center overflow-hidden rounded-full border border-ink text-[13px]">
                <button type="button" onClick={() => onSelect(f)} title={f.address} className="min-h-(--tap) px-3 font-medium">
                  {f.name}
                </button>
                <button type="button" onClick={() => onRemoveFavorite(f.id)} aria-label={`${f.name} 즐겨찾기 삭제`} className="min-h-(--tap) min-w-(--tap) border-l border-ink text-zinc-600">
                  ×
                </button>
              </span>
            ))}
          </div>
        </>
      )}

      {places.recents.length > 0 && (
        <>
          <p className={heading}>최근 출발지</p>
          <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-lg border border-line-strong text-[13px]">
            {places.recents.map((r) => (
              <li key={`${r.coord.lat},${r.coord.lng}`} className="flex items-center">
                <button type="button" onClick={() => onSelect(r)} className="min-h-(--tap) min-w-0 flex-1 truncate px-2 text-left">
                  {r.address}
                </button>
                <button type="button" onClick={() => onRemoveRecent(r)} aria-label={`${r.address} 기록 삭제`} className="min-h-(--tap) min-w-(--tap) text-zinc-600">
                  ×
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="flex flex-wrap items-center gap-1">
        <button type="button" data-testid="origin-map-pick" onClick={onPickOrigin} disabled={pickingOrigin} className={smallButton}>
          {pickingOrigin ? "찍는 중…" : "지도에서 직접 찍기"}
        </button>
        {naming ? (
          <>
            <input
              type="text"
              value={name}
              maxLength={MAX_FAVORITE_NAME}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  save();
                }
              }}
              placeholder="예: 집, 회사"
              aria-label="즐겨찾기 이름"
              className="field w-32! text-[13px]"
            />
            <button type="button" onClick={save} className={smallButton}>등록</button>
            <button type="button" onClick={() => setNaming(false)} className={smallButton}>취소</button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setNaming(true)}
            disabled={!canSave || places.favorites.length >= MAX_FAVORITES}
            title={canSave ? "" : "출발지 위치를 먼저 정해 주세요"}
            className={smallButton}
          >
            ★ 지금 출발지 등록
          </button>
        )}
      </div>

      {notice && <p role="status" className="text-xs text-amber-800">{notice}</p>}

      {hasAny && (
        <div className="text-xs text-zinc-600">
          <p>이 컴퓨터의 브라우저에만 저장돼요. 공용 컴퓨터라면 쓴 뒤 지워 주세요.</p>
          <button type="button" onClick={onClearAll} className="btn btn-link -ml-2">모두 지우기</button>
        </div>
      )}
    </div>
  );
}
