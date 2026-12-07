// Design Ref: §3.1 예시 파일 — 사용법 1장과 ① 목록 올리기 패널이 같이 쓰는 받기 링크 (플랜 14)
// 예시 파일은 접속 코드 없이 받는다(5.1 ④). 서버 · 브라우저 어디서나 그려지도록 상태가 없다.

/** 내려받는 이름은 한글로, 서버의 파일 이름은 주소에 쓰기 쉬운 영문으로 둔다 */
export const SAMPLE_FILES = {
  xlsx: { href: "/sample/sample-parcels.xlsx", download: "예시_필지목록.xlsx" },
  csv: { href: "/sample/sample-parcels.csv", download: "예시_필지목록.csv" },
} as const;

export default function SampleFiles({ className = "" }: { className?: string }) {
  return (
    <div data-testid="sample-files" className={className}>
      <p>
        예시 파일 받기(주소 5곳):{" "}
        <a
          href={SAMPLE_FILES.xlsx.href}
          download={SAMPLE_FILES.xlsx.download}
          data-testid="sample-xlsx"
          className="font-medium text-day-1 underline underline-offset-2"
        >
          엑셀(.xlsx)
        </a>
        {" · "}
        <a
          href={SAMPLE_FILES.csv.href}
          download={SAMPLE_FILES.csv.download}
          data-testid="sample-csv"
          className="font-medium text-day-1 underline underline-offset-2"
        >
          CSV
        </a>
      </p>
      <p data-testid="sample-csv-note" className="mt-0.5 text-[11px] leading-4 text-zinc-500">
        CSV는 엑셀에서 한글이 깨져 보일 수 있어요. 그럴 땐 xlsx를 쓰세요
      </p>
    </div>
  );
}
