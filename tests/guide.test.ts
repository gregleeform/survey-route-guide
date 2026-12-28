// 플랜 13-4: 사용법 화면 — 목차 · 옆 목차 · 장이 서로 맞는지 (DESIGN 7.5)

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDE_CHAPTERS, chapterOfHash, hashId, pagerOf } from "@/lib/core/guide";

const DIR = join(__dirname, "..", "components", "guide");
const sources = readdirSync(DIR)
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => readFileSync(join(DIR, f), "utf8"))
  .join("\n");
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe("장 목록", () => {
  it("장 번호는 1부터 차례로이고, 이름 · 한 줄 설명이 있다", () => {
    GUIDE_CHAPTERS.forEach((c, i) => {
      expect(c.no).toBe(i + 1);
      expect(c.title.length).toBeGreaterThan(0);
      expect(c.summary.length).toBeGreaterThan(0);
    });
  });

  it("장 · 소제목의 주소(#뒤)는 겹치지 않고, 소제목은 자기 장 이름으로 시작한다", () => {
    const ids = GUIDE_CHAPTERS.flatMap((c) => [c.id, ...(c.subs ?? []).map((s) => s.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of GUIDE_CHAPTERS) for (const s of c.subs ?? []) expect(s.id.startsWith(`${c.id}-`)).toBe(true);
  });

  it("README의 접는 칸과 같은 이름의 장이 있다", () => {
    const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8");
    for (const title of ["쓰는 법", "결과 읽는 법", "순서 바꾸기 · 여러 날", "현장에 가져가기", "알아 두세요", "잘 안 될 때"]) {
      expect(GUIDE_CHAPTERS.some((c) => c.title === title), title).toBe(true);
      expect(readme.includes(title), `README: ${title}`).toBe(true);
    }
  });
});

describe("플랜 14: 사용법과 README가 같은 말을 한다", () => {
  const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8");
  const NAVER = "네이버 지도는 경로를 보여 준 뒤 [안내 시작]을 누르면 안내해요";
  const PARKING_WORDS = ["직선으로 100m보다 멀 때만", "300m → 700m → 1.5km → 3km", "6필지까지", "지도에 P가 없어요", "직선거리"];

  it("차 세우는 곳 설명이 소제목 · 세 경우 · 한계까지 둘 다 있다", () => {
    expect(GUIDE_CHAPTERS.find((c) => c.id === "read")?.subs?.some((s) => s.id === "read-parking")).toBe(true);
    expect(readme.includes("### 차 세우는 곳은 이렇게 정해요")).toBe(true);
    for (const word of PARKING_WORDS) {
      expect(count(sources, word), `사용법: ${word}`).toBeGreaterThan(0);
      expect(readme.includes(word), `README: ${word}`).toBe(true);
    }
  });

  it("겹친 경로를 읽는 법(플랜 26)이 둘 다 있다", () => {
    for (const word of ["나란한 두 줄", "갔다가 같은 길로 되돌아오는 곳", "나중에 가는 길이 그림자와 함께 위로"]) {
      expect(sources.includes(word), `사용법: ${word}`).toBe(true);
      expect(readme.includes(word), `README: ${word}`).toBe(true);
    }
  });

  it("뒤로 가기와 묶음 쓰는 법(플랜 27)이 둘 다 있고, 없어진 단추 이름이 남아 있지 않다", () => {
    for (const word of ["바로 앞 단계로 가요. 브라우저의 뒤로 가기도 같아요", "[묶음으로 저장]", "[← 뒤로] → [동선 만들기]"]) {
      expect(sources.includes(word), `사용법: ${word}`).toBe(true);
      expect(readme.includes(word), `README: ${word}`).toBe(true);
    }
    for (const gone of ["설정 바꾸기", "[불러오기]", "[선택 삭제]"]) {
      expect(sources.includes(gone), `사용법: ${gone}`).toBe(false);
      expect(readme.includes(gone), `README: ${gone}`).toBe(false);
    }
  });

  it("네이버 [안내 시작] 안내가 둘 다 있다", () => {
    expect(sources.includes(NAVER)).toBe(true);
    expect(readme.includes(NAVER)).toBe(true);
  });

  it("예시 파일 링크가 둘 다 있고 가리키는 파일이 있다", () => {
    for (const file of ["sample-parcels.xlsx", "sample-parcels.csv"]) {
      expect(readme.includes(`public/sample/${file}`), `README: ${file}`).toBe(true);
    }
    expect(sources.includes("SampleFiles")).toBe(true);
    expect(readFileSync(join(__dirname, "..", "components", "SampleFiles.tsx"), "utf8")).toContain("한글이 깨져 보일 수 있어요");
  });
});

describe("플랜 18: 높낮이 설명이 사용법과 README에 같이 있다", () => {
  const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8");

  it("소제목 · 규칙 · 한계 · 출처", () => {
    expect(GUIDE_CHAPTERS.find((c) => c.id === "read")?.subs?.some((s) => s.id === "read-height")).toBe(true);
    expect(readme.includes("### 높낮이")).toBe(true);
    for (const word of ["10m 이상", "오르막 모름", "길 중간의 오르내림", "처음에는 방문 순서에 높이를 넣지 않아요", "2000년", "SRTM (U.S. Geological Survey)"]) {
      expect(count(sources, word), `사용법: ${word}`).toBeGreaterThan(0);
      expect(readme.includes(word), `README: ${word}`).toBe(true);
    }
  });
});

describe("플랜 19: 높은 곳 먼저 설명이 사용법과 README에 같이 있다", () => {
  const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8");

  it("소제목 · 켜는 곳 · 규칙 · 알림", () => {
    expect(GUIDE_CHAPTERS.find((c) => c.id === "read")?.subs?.some((s) => s.id === "read-highfirst")).toBe(true);
    expect(readme.includes("### 높은 곳 먼저")).toBe(true);
    for (const word of ["걸어서 오르막 줄이기", "10m마다 1분", "700m 이하", "오르막을 따지지 않은 순서보다", "회색 점선", "처음에는 꺼져 있어요"]) {
      expect(count(sources, word), `사용법: ${word}`).toBeGreaterThan(0);
      expect(readme.includes(word), `README: ${word}`).toBe(true);
    }
  });
});

describe("본문과 목차가 맞는다", () => {
  it("모든 장과 소제목이 본문에 id로 한 번씩 있다", () => {
    for (const c of GUIDE_CHAPTERS) {
      expect(count(sources, `id="${c.id}"`), `장 ${c.id}`).toBe(1);
      for (const s of c.subs ?? []) expect(count(sources, `id="${s.id}"`), `소제목 ${s.id}`).toBe(1);
    }
  });

  it("본문의 #링크는 모두 있는 장이나 소제목을 가리킨다", () => {
    const known = new Set(GUIDE_CHAPTERS.flatMap((c) => [c.id, ...(c.subs ?? []).map((s) => s.id)]));
    const links = [...sources.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    for (const id of links) expect(known.has(id), `#${id}`).toBe(true);
  });

  it("본문의 id가 목록에 없는 장 · 소제목은 없다", () => {
    const known = new Set(GUIDE_CHAPTERS.flatMap((c) => [c.id, ...(c.subs ?? []).map((s) => s.id)]));
    const ids = [...sources.matchAll(/ id="([a-z-]+)"/g)].map((m) => m[1]).filter((id) => GUIDE_CHAPTERS.some((c) => id === c.id || id.startsWith(`${c.id}-`)));
    for (const id of ids) expect(known.has(id), id).toBe(true);
  });
});

describe("chapterOfHash — 주소의 # 뒤로 보여 줄 장 찾기", () => {
  it("장 이름이면 그 장, 소제목이면 그 소제목이 든 장이다", () => {
    expect(chapterOfHash("#start")?.id).toBe("start");
    expect(chapterOfHash("#how-select")?.id).toBe("how");
    expect(chapterOfHash("#field-navi")?.id).toBe("field");
  });

  it("비었거나 모르는 이름이면 목차(null)다", () => {
    for (const h of ["", "#", "#nothing", "#how-", "#%E0%A4%A"]) expect(chapterOfHash(h), h).toBeNull();
  });
});

describe("hashId — 주소의 # 뒤를 안전하게 읽기", () => {
  it("#를 떼고 퍼센트 인코딩을 푼다", () => {
    expect(hashId("#how-select")).toBe("how-select");
    expect(hashId("#%ED%99%94%EB%A9%B4")).toBe("화면");
    expect(hashId("how")).toBe("how");
  });

  it("잘못된 인코딩이어도 오류를 내지 않고 빈 글(= 목차)이다", () => {
    for (const h of ["#%E0%A4%A", "#how-%E0%A4%A", "#%", "%E0%A4%A"]) {
      expect(() => hashId(h), h).not.toThrow();
      expect(hashId(h), h).toBe("");
    }
  });

  it("chapterOfHash는 hashId와 같은 해석을 쓴다", () => {
    expect(chapterOfHash("#how-%E0%A4%A")).toBeNull();
    expect(chapterOfHash("#%68ow")?.id).toBe("how"); // %68 = h
  });
});

describe("pagerOf — 이전 · 다음", () => {
  it("첫 장은 이전이 없고 둘째 장 · 마지막 장은 이웃을 가리킨다", () => {
    const first = GUIDE_CHAPTERS[0];
    const last = GUIDE_CHAPTERS[GUIDE_CHAPTERS.length - 1];
    expect(pagerOf(first.id).prev).toBeNull();
    expect(pagerOf(first.id).next?.id).toBe(GUIDE_CHAPTERS[1].id);
    expect(pagerOf(last.id).prev?.id).toBe(GUIDE_CHAPTERS[GUIDE_CHAPTERS.length - 2].id);
    expect(pagerOf(last.id).next).toBeNull();
  });
});
