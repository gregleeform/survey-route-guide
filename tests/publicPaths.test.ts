// 플랜 13-0 · 13-4: 접속 코드 없이 열리는 공개 경로 목록 (DESIGN 5.1 ④ · 5.2 · 9장)

import { describe, expect, it } from "vitest";
import { isPublicPath } from "@/lib/core/publicPaths";

describe("isPublicPath — 접속 코드 없이 열리는 곳", () => {
  it("입장 화면과 코드 확인 API는 전부터 공개다", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/auth")).toBe(true);
    expect(isPublicPath("/api/auth/logout")).toBe(true);
  });

  it("사용법 화면과 그 그림 · 캡처는 공개다", () => {
    expect(isPublicPath("/guide")).toBe(true);
    expect(isPublicPath("/guide/hero.svg")).toBe(true);
    expect(isPublicPath("/guide/screen-map.jpg")).toBe(true);
  });

  it("예시 파일은 공개다 (플랜 14)", () => {
    expect(isPublicPath("/sample/sample-parcels.xlsx")).toBe(true);
    expect(isPublicPath("/sample/sample-parcels.csv")).toBe(true);
  });

  it("로고 아이콘은 공개다 — 입장 화면의 탭 아이콘과 홈 화면 아이콘 (플랜 23)", () => {
    expect(isPublicPath("/icon.svg")).toBe(true);
    expect(isPublicPath("/apple-icon.png")).toBe(true);
  });

  it("앱 화면과 나머지 API는 공개가 아니다", () => {
    for (const path of ["/", "/go", "/api/geocode", "/api/matrix", "/api/route-legs"]) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });

  it("이름만 비슷한 경로는 공개가 아니다 (경계는 /guide 와 /guide/ 뿐)", () => {
    for (const path of ["/guidebook", "/guide-x", "/guides", "/gui", "/login2x/guide", "/sample", "/samples/a.csv", "/sample-x", "/icon.svg/x", "/icon.png", "/apple-icon.svg", "/icons.svg"]) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });

  it("점 경로(..)로 /guide 밑에서 다른 곳으로 빠져나가지 못한다 — 주소는 비교 전에 정리된다", () => {
    // Next의 nextUrl.pathname은 URL 표준대로 정리된 값이다. 정리된 뒤에는 /api/matrix라 막힌다
    for (const raw of ["http://x/guide/../api/matrix", "http://x/guide/%2e%2e/api/matrix"]) {
      const { pathname } = new URL(raw);
      expect(pathname).toBe("/api/matrix");
      expect(isPublicPath(pathname)).toBe(false);
    }
  });
});
