// Design Ref: §7.5 사용법 `/guide` — 장 목록. 목차 · 옆 목차 · 이전/다음이 모두 이 목록 하나에서 나오고,
// 본문(components/guide)의 id와 맞는지는 tests/guide.test.ts가 확인한다. 본문과 README는 손으로 맞춘다(CLAUDE.md 7장).

export type GuideSub = { id: string; title: string };
export type GuideChapter = {
  /** 주소의 # 뒤 (예: /guide#how) */
  id: string;
  no: number;
  title: string;
  /** 목차에 보이는 한 줄 */
  summary: string;
  subs?: GuideSub[];
};

export const GUIDE_CHAPTERS: GuideChapter[] = [
  { id: "start", no: 1, title: "시작 전에 세 가지", summary: "엑셀 · 30필지 · 길찾기 한도, 이것만 알면 돼요" },
  {
    id: "how",
    no: 2,
    title: "쓰는 법",
    summary: "올리고, 고르고, 동선 만들기",
    subs: [
      { id: "how-upload", title: "① 목록 올리기" },
      { id: "how-select", title: "② 고르기 · 설정" },
      { id: "how-result", title: "③ 결과" },
    ],
  },
  {
    id: "read",
    no: 3,
    title: "결과 읽는 법",
    summary: "지도의 표시와 순서표",
    subs: [
      { id: "read-map", title: "지도" },
      { id: "read-parking", title: "차 세우는 곳은 이렇게 정해요" },
      { id: "read-height", title: "높낮이" },
      { id: "read-highfirst", title: "높은 곳 먼저" },
      { id: "read-table", title: "순서표" },
    ],
  },
  { id: "reorder", no: 4, title: "순서 바꾸기 · 여러 날", summary: "끌어 맞바꾸기 · 하루 18곳씩 나누기" },
  {
    id: "field",
    no: 5,
    title: "현장에 가져가기",
    summary: "인쇄 · 엑셀 · 내비",
    subs: [
      { id: "field-print", title: "인쇄용 화면" },
      { id: "field-excel", title: "엑셀 내려받기" },
      { id: "field-navi", title: "내비로 보내기" },
      { id: "field-phone-qr", title: "업무용 폰 QR" },
    ],
  },
  { id: "notes", no: 6, title: "알아 두세요", summary: "헷갈리기 쉬운 것" },
  { id: "trouble", no: 7, title: "잘 안 될 때", summary: "보이는 것 → 이렇게 하세요", subs: [{ id: "trouble-report", title: "문제를 알려 주실 때" }] },
  { id: "gallery", no: 8, title: "화면 모습", summary: "공개 장소로 만든 결과" },
];

/** 주소의 # 뒤를 읽는다: #를 떼고 퍼센트 인코딩을 푼다. 잘못된 인코딩(%E0%A4%A 같은 것)이면 오류 없이 빈 글이다 — 해시는 누구나 손으로 고칠 수 있다 */
export function hashId(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, ""));
  } catch {
    return "";
  }
}

/** 주소의 # 뒤로 보여 줄 장. 장 이름이나 그 장의 소제목이면 그 장이고, 비었거나 모르는 이름이면 null(목차) */
export function chapterOfHash(hash: string): GuideChapter | null {
  const id = hashId(hash);
  if (!id) return null;
  return GUIDE_CHAPTERS.find((c) => c.id === id || c.subs?.some((s) => s.id === id)) ?? null;
}

/** 이전 · 다음 장. 첫 장의 이전과 마지막 장의 다음은 null(그 자리는 목차로 간다) */
export function pagerOf(id: string): { prev: GuideChapter | null; next: GuideChapter | null } {
  const i = GUIDE_CHAPTERS.findIndex((c) => c.id === id);
  return { prev: GUIDE_CHAPTERS[i - 1] ?? null, next: GUIDE_CHAPTERS[i + 1] ?? null };
}
