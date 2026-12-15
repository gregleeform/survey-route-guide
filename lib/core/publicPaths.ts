// Design Ref: §5.1 ④ · 5.2 · 9 — 접속 코드(쿠키) 없이 열리는 경로의 목록. proxy.ts는 이 목록만 본다.
// 공개 경로를 늘릴 때는 DESIGN 5.1 ④에 먼저 적고 여기에 한 줄만 더한다(링크 미리보기 그림 `/og.png`, 로고 아이콘 `/icon.svg` · `/apple-icon.png` 등).
// pathname은 Next가 점 경로(..)를 정리한 값이다. 이 함수는 정리된 값만 받는다고 본다.

/** 이 경로 그대로일 때만 공개 */
const PUBLIC_EXACT = ["/login", "/guide", "/og.png", "/icon.svg", "/apple-icon.png"] as const;
/** 이 글자로 시작하면 공개 (경로 경계까지 적는다: "/guide/"는 "/guidebook"을 열지 않는다). "/sample/"은 예시 파일(DESIGN 3.1) */
const PUBLIC_PREFIX = ["/api/auth", "/guide/", "/sample/"] as const;

export function isPublicPath(pathname: string): boolean {
  return (PUBLIC_EXACT as readonly string[]).includes(pathname) || PUBLIC_PREFIX.some((prefix) => pathname.startsWith(prefix));
}
