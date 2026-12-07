import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isPublicPath } from "@/lib/core/publicPaths";
import { SESSION_COOKIE, sessionSecret, verifySessionToken } from "@/lib/server/session";

// Design Ref: §5.2 — 모든 화면·API 앞에서 접속 코드 통과 여부를 확인하는 문지기
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 입장 화면 · 코드 확인 API · 사용법 화면과 그림은 통과 전에도 열려 있어야 한다. 목록은 lib/core/publicPaths.ts 한 곳에 있다
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const ok = await verifySessionToken(
    request.cookies.get(SESSION_COOKIE)?.value,
    sessionSecret(),
  );
  if (ok) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return Response.json(
      { error: { code: "UNAUTHORIZED", message: "접속 코드를 먼저 입력해 주세요." } },
      { status: 401 },
    );
  }
  // 휴대폰 목록(/go#…)은 입장한 뒤 돌아오게 적어 둔다. # 뒤(동선)는 서버에 오지 않고 브라우저가 그대로 들고 간다 (DESIGN 3.4)
  const login = new URL("/login", request.url);
  if (pathname === "/go") login.searchParams.set("next", "/go");
  return NextResponse.redirect(login);
}

export const config = {
  // 정적 파일(_next, 아이콘)은 제외
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
