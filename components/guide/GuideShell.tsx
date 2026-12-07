"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { GUIDE_CHAPTERS, chapterOfHash, pagerOf } from "@/lib/core/guide";

// Design Ref: §7.5 — 처음에는 목차만, 장을 누르면 그 장만. 주소의 # 뒤가 곧 위치라서 뒤로 가기 · 링크 공유가 그대로 된다.
// 모든 장의 본문은 처음부터 html에 들어 있고(서버가 그림), 여기서는 보이는 장만 고른다.

const BASE_TITLE = "사용법 · 실태조사 길잡이";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export default function GuideShell({ home, bodies }: { home: ReactNode; bodies: Record<string, ReactNode> }) {
  // 서버가 그릴 때는 주소의 #를 모르므로 목차로 시작하고, 브라우저에서 읽는 즉시 그 장으로 바뀐다
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "");
  const chapter = chapterOfHash(hash);

  useEffect(() => {
    document.title = chapter ? `${chapter.title} — ${BASE_TITLE}` : BASE_TITLE;
    // 소제목 주소(#how-select)면 거기로, 아니면 맨 위로. 숨겨져 있던 것으로는 브라우저가 스스로 스크롤하지 못한다
    const id = decodeURIComponent(hash.replace(/^#/, ""));
    const target = chapter && id !== chapter.id ? document.getElementById(id) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [hash, chapter]);

  const pager = chapter ? pagerOf(chapter.id) : null;

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <header className="border-b border-line-strong bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
          <a href="#" className="text-[15px] font-bold">
            실태조사 길잡이
          </a>
          <span className="text-[14px] text-muted">사용법</span>
          <Link href="/" prefetch={false} className="btn btn-primary ml-auto">
            앱 열기
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        {!chapter ? (
          home
        ) : (
          <div className="flex flex-col gap-8 md:grid md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
            <nav aria-label="목차" className="md:sticky md:top-4 md:self-start">
              <a href="#" className="btn mb-3 w-full justify-start md:hidden">
                ← 목차
              </a>
              <ol className="hidden flex-col gap-1 md:flex">
                <li>
                  <a href="#" className="block rounded-lg px-3 py-2 text-[14px] text-muted hover:bg-white">
                    ← 목차
                  </a>
                </li>
                {GUIDE_CHAPTERS.map((c) => (
                  <li key={c.id}>
                    <a
                      href={`#${c.id}`}
                      aria-current={c.id === chapter.id ? "true" : undefined}
                      className="flex gap-2 rounded-lg px-3 py-2 text-[14px] hover:bg-white aria-[current=true]:bg-white aria-[current=true]:font-bold aria-[current=true]:shadow-sm"
                    >
                      <span className="w-4 shrink-0 text-muted">{c.no}</span>
                      {c.title}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>

            <article className="min-w-0">
              {GUIDE_CHAPTERS.map((c) => (
                <div key={c.id} hidden={c.id !== chapter.id}>
                  {bodies[c.id]}
                </div>
              ))}
              <nav aria-label="장 이동" className="mt-10 grid grid-cols-2 gap-3">
                {pager?.prev ? (
                  <a href={`#${pager.prev.id}`} className="flex flex-col rounded-xl border border-line-strong bg-white px-4 py-3 hover:border-ink">
                    <small className="text-muted">이전</small>
                    <b>{pager.prev.title}</b>
                  </a>
                ) : (
                  <span />
                )}
                <a href={pager?.next ? `#${pager.next.id}` : "#"} className="col-start-2 flex flex-col rounded-xl border border-line-strong bg-white px-4 py-3 text-right hover:border-ink">
                  <small className="text-muted">{pager?.next ? "다음" : "처음으로"}</small>
                  <b>{pager?.next ? pager.next.title : "목차"}</b>
                </a>
              </nav>
            </article>
          </div>
        )}
      </main>
    </div>
  );
}
