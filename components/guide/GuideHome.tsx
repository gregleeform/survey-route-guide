// Design Ref: §7.5 — 사용법의 처음 화면: 한 줄 소개 · 그림 · 목차. 목차는 장 목록(lib/core/guide.ts)에서 나온다.

import { GUIDE_CHAPTERS } from "@/lib/core/guide";
import { Fig, Note } from "./ui";

export default function GuideHome() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold leading-tight">엑셀 목록으로 짧게 다닐 수 있는 방문 순서를</h1>
        <p className="text-[16px] leading-7">
          <b>엑셀 필지 목록(지번 주소)을 올리면, 자차 · 대중교통 · 도보별로 총 소요 시간이 짧은 방문 순서를 추천해 지도와 표로 보여 줘요.</b> 엑셀 · A4 인쇄 · 휴대폰 내비로 내보내요. 설치 없이 브라우저에서 써요.
        </p>
      </div>

      <Fig src="/guide/hero.svg" width={1200} height={387} alt="엑셀 목록을 올리면 짧게 다닐 수 있는 동선이 번호로 이은 지도로 나오고, 순서표 · A4 인쇄 · 휴대폰 내비로 내보내요" />
      <Fig src="/guide/features.svg" width={1200} height={250} alt="핵심 기능 — 짧게 다닐 순서 추천, 지도에서 바로 바꾸기, A4 한 장 + QR, 배차 차량 내비로" />

      <Note>
        이동 시간은 <b>지금의 교통 상황</b> 기준 참고값이에요. 조사 날짜 · 출발 시각의 교통은 반영하지 않아요. 순서는 <b>자차</b>는 필지가 <b>12곳까지는 가장 짧은 순서를 정확히</b> 구하고, <b>13곳 이상이면 가장 짧은 순서에 가까운 순서</b>를 찾아요(최단이 아닐 수 있어요). <b>대중교통</b>과 <b>도보</b>는 필지 수와 상관없이 순서를 <b>직선거리로 어림해서</b> 정하므로, 실제로 가장 짧은 순서와 다를 수 있어요. 화면에도 같은 안내가 떠요.
      </Note>

      <section aria-labelledby="guide-toc" className="flex flex-col gap-3">
        <h2 id="guide-toc" className="text-xl font-bold">
          목차
        </h2>
        <ol className="flex flex-col gap-2">
          {GUIDE_CHAPTERS.map((c) => (
            <li key={c.id}>
              <a href={`#${c.id}`} className="flex min-h-11 items-center gap-3 rounded-xl border border-line-strong bg-white px-4 py-3 hover:border-ink">
                <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-day-1 text-base font-bold text-white">
                  {c.no}
                </span>
                <span className="flex flex-col">
                  <b className="text-[16px]">{c.title}</b>
                  <span className="text-[13px] text-muted">{c.summary}</span>
                </span>
              </a>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
