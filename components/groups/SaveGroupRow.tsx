"use client";

import { useState } from "react";
import { MAX_GROUPS, MAX_GROUP_NAME_LENGTH } from "@/lib/core/groups";

// Design Ref: §7.3 ② 필지 고르기 카드 맨 아래 — 고른 필지를 묶음으로 저장 (nice 2, 이 컴퓨터의 브라우저에만)
export default function SaveGroupRow({
  selectedCount,
  groupCount,
  notice,
  onSave,
}: {
  selectedCount: number;
  groupCount: number;
  /** 저장 결과 안내 */
  notice: string;
  /** 받아들여졌으면 true (문제가 있으면 notice에 이유가 나오고 false) */
  onSave: (name: string) => boolean;
}) {
  const [name, setName] = useState("");
  /** 이름 칸을 폈는지. 저장하면 다시 접는다 */
  const [open, setOpen] = useState(false);

  if (!open || selectedCount === 0) {
    return (
      <div data-testid="group-save" className="mt-2 border-t border-line pt-2 text-xs">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 text-muted">{selectedCount > 0 ? `고른 ${selectedCount}곳을 다음에도 쓰려면` : "필지를 고르면 묶음으로 저장할 수 있어요"}</p>
          <button type="button" data-testid="group-save-open" disabled={selectedCount === 0} onClick={() => setOpen(true)} className="btn shrink-0">
            묶음으로 저장
          </button>
        </div>
        {notice && (
          <p role="status" aria-live="polite" className="mt-1 font-medium">
            {notice}
          </p>
        )}
      </div>
    );
  }

  return (
    <form
      data-testid="group-save"
      className="mt-2 space-y-1.5 border-t border-line pt-2 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        if (!onSave(name)) return;
        setName("");
        setOpen(false);
      }}
    >
      <label htmlFor="group-name" className="block text-[13px] font-bold">
        고른 {selectedCount}곳을 묶음으로 저장
      </label>
      <div className="flex gap-1">
        <input
          id="group-name"
          data-testid="group-name"
          type="text"
          value={name}
          maxLength={MAX_GROUP_NAME_LENGTH}
          onChange={(e) => setName(e.target.value)}
          placeholder="예: ○○동 1차 조사"
          className="field min-w-0 flex-1"
          autoFocus
        />
        <button type="submit" data-testid="group-save-button" className="btn shrink-0">
          저장
        </button>
        <button type="button" onClick={() => setOpen(false)} className="btn shrink-0">
          취소
        </button>
      </div>
      <p className="text-muted">
        이 컴퓨터의 브라우저에만, 주소와 위치만 저장해요. ({groupCount}/{MAX_GROUPS}개)
      </p>
      {notice && (
        <p role="status" aria-live="polite" className="font-medium">
          {notice}
        </p>
      )}
    </form>
  );
}
