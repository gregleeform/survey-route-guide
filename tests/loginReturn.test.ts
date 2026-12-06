// 플랜 11-4: 입장한 뒤 돌아갈 곳 — /go 링크로 왔으면 목록으로, 그 밖은 메인으로 (DESIGN 3.4)

import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { loginReturnPath } from "@/lib/core/loginReturn";

let proxy: (request: NextRequest) => Promise<Response>;

beforeAll(async () => {
  process.env.ACCESS_CODE = "correct-code-123";
  process.env.SESSION_SECRET = "x".repeat(64);
  ({ proxy } = await import("@/proxy"));
});

describe("loginReturnPath", () => {
  it.each([
    ["?next=%2Fgo", "/go"],
    ["?next=/go", "/go"],
    ["", "/"],
    ["?next=%2F", "/"],
    ["?next=https%3A%2F%2Fevil.example%2Fgo", "/"],
    ["?next=%2F%2Fevil.example", "/"],
    ["?next=%2Fgo%2F..%2Fapi", "/"],
  ])("%s → %s", (search, expected) => {
    expect(loginReturnPath(search)).toBe(expected);
  });
});

describe("proxy — 쿠키 없이 연 화면", () => {
  it("/go는 입장 화면으로 보내며 돌아올 곳을 적는다 (# 뒤는 브라우저가 그대로 들고 간다)", async () => {
    const res = await proxy(new NextRequest("http://localhost/go"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/login?next=%2Fgo");
  });

  it("그 밖의 화면은 지금처럼 입장 화면으로만 보낸다", async () => {
    const res = await proxy(new NextRequest("http://localhost/"));
    expect(res.headers.get("location")).toBe("http://localhost/login");
  });

  it("API는 지금처럼 401", async () => {
    expect((await proxy(new NextRequest("http://localhost/api/geocode", { method: "POST" }))).status).toBe(401);
  });
});
