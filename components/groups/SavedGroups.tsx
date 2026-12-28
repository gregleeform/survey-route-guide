"use client";

import { useState } from "react";
import { MAX_GROUP_NAME_LENGTH, newestFirst, savedDay, type ParcelGroup } from "@/lib/core/groups";

// Design Ref: §7.3 ① 저장한 묶음 — 줄을 누르면 불러온다. 이름 바꾸기 · 삭제는 위의 링크를 눌러야 줄마다 나온다 (저장은 ②의 SaveGroupRow)
export default function SavedGroups({
  groups,
  notice,
  onLoad,
  onRename,
  onDelete,
}: {
  groups: ParcelGroup[];
  /** 이름 바꾸기 · 삭제 결과 안내 */
  notice: string;
  onLoad: (id: string) => void;
  /** 받아들여졌으면 true (문제가 있으면 notice에 이유가 나오고 false) */
  onRename: (id: string, name: string) => boolean;
  onDelete: (id: string) => void;
}) {
  const [managing, setManaging] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  const status = notice && (
    <p data-testid="group-notice" role="status" aria-live="polite" className="text-xs font-medium">
      {notice}
    </p>
  );

  // 마지막 묶음을 지우면 접힌 상태로 돌아간다 (다음에 저장한 묶음이 펼친 채로 나오지 않게)
  if (groups.length === 0 && managing) setManaging(false);

  if (groups.length === 0) {
    return (
      <div className="space-y-1 px-1">
        <p data-testid="group-empty" className="text-xs text-muted">
          저장한 묶음이 없어요. ②에서 고른 필지를 묶음으로 저장할 수 있어요.
        </p>
        {status}
      </div>
    );
  }

  return (
    <section data-testid="group-list" aria-labelledby="sec-groups" className="card space-y-2 text-xs md:flex md:min-h-0 md:flex-col">
      <div className="flex items-center justify-between gap-2">
        <h2 id="sec-groups" className="section-title !mb-0">
          묶음 {groups.length}개
        </h2>
        <button
          type="button"
          data-testid="group-manage"
          aria-pressed={managing}
          onClick={() => {
            setManaging(!managing);
            setEditingId(null);
          }}
          className="btn btn-link"
        >
          {managing ? "완료" : "이름 바꾸기 · 삭제"}
        </button>
      </div>
      {!managing && <p className="text-muted">누르면 그 필지를 골라 ② 고르기 · 설정으로 가요. 최근에 저장한 것부터예요.</p>}
      {status}
      <ul data-testid="group-scroll" className="divide-y divide-line md:min-h-0 md:overflow-y-auto">
        {newestFirst(groups).map((g) => (
          <li key={g.id} data-testid="group-row" className="flex min-h-(--tap-row) items-center gap-1 text-[13px]">
            {managing && editingId === g.id ? (
              <form
                className="flex w-full gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (onRename(g.id, editName)) setEditingId(null);
                }}
              >
                <input
                  type="text"
                  value={editName}
                  maxLength={MAX_GROUP_NAME_LENGTH}
                  onChange={(e) => setEditName(e.target.value)}
                  aria-label={`${g.name} 새 이름`}
                  className="field min-w-0 flex-1 outline-offset-[-2px]!"
                  autoFocus
                />
                <button type="submit" className="btn">
                  확인
                </button>
                <button type="button" onClick={() => setEditingId(null)} className="btn">
                  취소
                </button>
              </form>
            ) : (
              <>
                {managing ? (
                  <>
                    <span title={g.name} className="min-w-0 flex-1 truncate font-medium">{g.name}</span>
                    <button
                      type="button"
                      data-testid="group-rename"
                      onClick={() => {
                        setEditingId(g.id);
                        setEditName(g.name);
                      }}
                      className="btn min-h-[calc(var(--tap)-6px)]! px-2! text-xs!"
                      aria-label={`${g.name} 이름 바꾸기`}
                    >
                      이름
                    </button>
                    <button
                      type="button"
                      data-testid="group-delete"
                      onClick={() => {
                        if (window.confirm(`'${g.name}' 묶음을 지울까요? 지우면 되돌릴 수 없어요.`)) onDelete(g.id);
                      }}
                      className="btn btn-danger min-h-[calc(var(--tap)-6px)]! px-2! text-xs!"
                      aria-label={`${g.name} 삭제`}
                    >
                      삭제
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-testid="group-load"
                    onClick={() => onLoad(g.id)}
                    title={g.name}
                    aria-label={`${g.name} ${g.parcels.length}곳 불러오기`}
                    className="flex min-h-(--tap-row) min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left -outline-offset-2 hover:bg-bg"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium">{g.name}</span>
                    <span className="shrink-0 text-xs text-muted">
                      {g.parcels.length}곳 · {savedDay(g.savedAt)}
                    </span>
                    <span aria-hidden className="text-gray-400">›</span>
                  </button>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
