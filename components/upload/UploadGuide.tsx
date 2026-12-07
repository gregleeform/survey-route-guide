// Design Ref: §7.3 첫 화면 안내 — 목록이 비었을 때 ① 패널에 보이는 안내 상자 (엑셀 칸 그림 · 규칙 · 예시 파일 · 사용법 링크)
// 상태가 없는 부품이다. 목록에 필지가 생기면 UploadPanel이 이 상자를 빼고 짧은 안내 문단만 남긴다.

import SampleFiles from "@/components/SampleFiles";
import { FORMAT_EXAMPLE_ADDRESSES } from "@/lib/core/sampleRows";

const cell = "border-t border-line-strong px-2 py-1.5";

/** 엑셀 칸 그림: A열만 강조하고 제목 줄이 없다는 것을 보여 준다 */
function SheetPicture() {
  return (
    <div
      role="img"
      aria-label={`엑셀 예시: A열의 1행부터 지번 주소가 한 줄씩 있어요. ${FORMAT_EXAMPLE_ADDRESSES.join(", ")}. 제목 줄은 없어요.`}
      data-testid="format-example"
      className="grid grid-cols-[26px_minmax(0,1fr)_44px_44px] overflow-hidden rounded-lg border border-line-strong bg-white text-xs leading-[1.3]"
    >
      <div aria-hidden="true" className="bg-bg py-1" />
      <div aria-hidden="true" className="bg-blue-100 px-2 py-1 text-center font-bold text-blue-900">A</div>
      <div aria-hidden="true" className="bg-bg py-1 text-center text-muted">B</div>
      <div aria-hidden="true" className="bg-bg py-1 text-center text-muted">C</div>
      {FORMAT_EXAMPLE_ADDRESSES.map((address, i) => (
        <div key={address} aria-hidden="true" className="contents">
          <div className={`${cell} bg-bg text-center text-muted`}>{i + 1}</div>
          <div className={`${cell} truncate bg-blue-50`}>{address}</div>
          <div className={cell} />
          <div className={cell} />
        </div>
      ))}
    </div>
  );
}

export default function UploadGuide() {
  return (
    <div data-testid="upload-guide" className="space-y-2 rounded-lg border border-line bg-gray-50 p-3">
      <p className="text-sm font-bold">엑셀은 이렇게 만들어요</p>
      <SheetPicture />
      <p className="text-xs leading-[1.55] text-gray-700">
        <b>첫 열(A)</b>에 지번 주소를 <b>첫 줄부터</b> 적어요. 제목 줄은 두지 않고, 둘째 열부터는 읽지 않아요. 이름 · 연락처 같은 개인정보는 넣지 마세요.
      </p>
      <SampleFiles className="text-xs text-zinc-600" />
      <a href="/guide" target="_blank" rel="noopener" data-testid="panel-guide" className="btn rounded-full text-[13px]">
        사용법 보기 ↗<span className="sr-only"> (새 탭)</span>
      </a>
    </div>
  );
}
