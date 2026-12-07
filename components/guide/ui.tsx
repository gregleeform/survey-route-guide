// Design Ref: §7.5 — 사용법 본문에 쓰는 작은 틀. 서버에서 그려지고, 보이는 장 고르기는 GuideShell이 한다.

import Image from "next/image";
import type { ReactNode } from "react";
import { GUIDE_CHAPTERS } from "@/lib/core/guide";

/** 한 장. 이름과 번호는 장 목록에서 가져와 목차와 어긋나지 않게 한다 */
export function Chapter({ id, children }: { id: string; children: ReactNode }) {
  const chapter = GUIDE_CHAPTERS.find((c) => c.id === id);
  if (!chapter) throw new Error(`사용법에 없는 장: ${id}`);
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex flex-col gap-4 text-[15px] leading-7">
      <h2 id={`${id}-title`} className="flex items-center gap-3 text-2xl font-bold leading-tight">
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-day-1 text-base text-white">
          {chapter.no}
        </span>
        {chapter.title}
      </h2>
      {children}
    </section>
  );
}

/** 장 안의 소제목 (목차에서 바로 올 수 있다) */
export function Sub({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h3 id={id} className="mt-3 scroll-mt-4 text-lg font-bold">
      {children}
    </h3>
  );
}

/** 안내 한 줄 (참고 · 주의) */
export function Note({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-line-strong bg-white px-4 py-3 text-[14px] leading-6 text-muted">{children}</p>;
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5">{children}</ul>;
}

export function Steps({ children }: { children: ReactNode }) {
  return <ol className="list-decimal space-y-1.5 pl-5">{children}</ol>;
}

/** 표. 좁은 화면에서는 옆으로 밀어 본다 */
export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line-strong bg-white">
      <table className="w-full border-collapse text-left text-[14px] leading-6 break-words">
        <thead className="bg-bg">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="border-b border-line-strong px-3 py-2 font-bold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="align-top">
              {row.map((cell, j) => (
                <td key={j} className="border-t border-line px-3 py-2">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 그림 · 캡처. 파일은 public/guide 한 벌이고 README도 같은 파일을 가리킨다.
 * 글이 든 그림(wide)은 휴대폰 폭으로 줄이면 글자가 읽히지 않아, 일정 폭 밑으로는 줄이지 않고 옆으로 밀어 보게 한다.
 */
export function Fig({ src, width, height, alt, wide = true }: { src: string; width: number; height: number; alt: string; wide?: boolean }) {
  return (
    <figure className="flex flex-col gap-1">
      <div className="overflow-x-auto rounded-xl">
        <Image
          unoptimized
          src={src}
          width={width}
          height={height}
          alt={alt}
          className={`h-auto w-full rounded-xl border border-line-strong bg-white ${wide ? "min-w-[760px] md:min-w-0" : ""}`}
        />
      </div>
      {wide && <figcaption className="text-[12px] text-muted md:hidden">글이 작으면 옆으로 밀어서 보세요</figcaption>}
    </figure>
  );
}
