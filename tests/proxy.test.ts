// 플랜 13-4: 문지기(proxy.ts)가 공개 경로는 쿠키 없이 통과시키고 나머지는 막는지

import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";

beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret";
  process.env.ACCESS_CODE = "test-code";
});

const get = (path: string) => proxy(new NextRequest(`http://localhost${path}`));
const passes = (res: Response) => res.headers.get("x-middleware-next") === "1";

describe("proxy — 쿠키 없이 부를 때", () => {
  it("사용법 화면과 그림은 통과한다", async () => {
    for (const path of ["/guide", "/guide/hero.svg", "/guide/screen-table.jpg", "/login"]) {
      expect(passes(await get(path)), path).toBe(true);
    }
  });

  it("예시 파일은 통과한다 (플랜 14)", async () => {
    for (const path of ["/sample/sample-parcels.xlsx", "/sample/sample-parcels.csv"]) {
      expect(passes(await get(path)), path).toBe(true);
    }
  });

  it("앱 화면은 입장 화면으로 보낸다", async () => {
    const res = await get("/");
    expect(passes(res)).toBe(false);
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/login");
  });

  it("API는 401이고, /guide와 이름이 비슷한 곳도 막는다", async () => {
    expect((await get("/api/matrix")).status).toBe(401);
    expect(passes(await get("/guidebook"))).toBe(false);
    expect(passes(await get("/samples/a.csv"))).toBe(false);
  });
});
