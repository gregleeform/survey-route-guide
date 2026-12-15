"use client";

import { useState } from "react";
import { MAX_GROUP_NAME_LENGTH, type ParcelGroup } from "@/lib/core/groups";

// Design Ref: §7.3 ① 저장한 묶음 — 불러오기만. 이름 바꾸기 · 삭제는 위의 링크를 눌러야 줄마다 나온다 (저장은 ②의 SaveGroupRow)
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
    <section data-testid="group-list" aria-labelledby="sec-groups" className="card space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h2 id="sec-groups" className="section-title !mb-0">
          저장한 묶음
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
      {!managing && <p className="text-muted">불러오면 그 필지를 골라 ② 고르기 · 설정으로 가요.</p>}
      {status}
      <ul className="divide-y divide-line">
        {groups.map((g) => (
          <li key={g.id} data-testid="group-row" className="flex flex-wrap items-center gap-1 py-1">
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
                  className="field min-w-0 flex-1"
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
                <span className="min-w-0 flex-1 break-all">
                  <strong className="block">{g.name}</strong>
                  <span className="text-muted">
                    {g.parcels.length}곳 · {g.savedAt.slice(0, 10)}
                  </span>
                </span>
                {managing ? (
                  <>
                    <button
                      type="button"
                      data-testid="group-rename"
                      onClick={() => {
                        setEditingId(g.id);
                        setEditName(g.name);
                      }}
                      className="btn"
                      aria-label={`${g.name} 이름 바꾸기`}
                    >
                      이름 바꾸기
                    </button>
                    <button
                      type="button"
                      data-testid="group-delete"
                      onClick={() => {
                        if (window.confirm(`'${g.name}' 묶음을 지울까요? 지우면 되돌릴 수 없어요.`)) onDelete(g.id);
                      }}
                      className="btn btn-danger"
                      aria-label={`${g.name} 삭제`}
                    >
                      삭제
                    </button>
                  </>
                ) : (
                  <button type="button" data-testid="group-load" onClick={() => onLoad(g.id)} className="btn" aria-label={`${g.name} 불러오기`}>
                    불러오기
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
