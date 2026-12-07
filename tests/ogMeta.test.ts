// 플랜 16: 링크 미리보기(og) — 글 · 그림 주소 · 그림 크기 · 접속 코드 없이 받기 (DESIGN 7.6)

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { OG_IMAGE_PATH, OG_IMAGE_SIZE, SITE_DESCRIPTION, SITE_NAME, SITE_URL, siteMetadata } from "@/lib/core/ogMeta";
import { isPublicPath } from "@/lib/core/publicPaths";
import { proxy } from "@/proxy";

const PNG = join(process.cwd(), "public", "og.png");

describe("미리보기 글", () => {
  it("이름과 설명이 있고, 설명에 '직원용 · 접속 코드 필요'가 있다 (2026-12-07 사용자)", () => {
    expect(SITE_NAME).toBe("실태조사 길잡이");
    expect(SITE_DESCRIPTION).toContain("직원용 · 접속 코드 필요");
  });

  it("최단을 단정하지 않는다 (DESIGN 3.2 문구 규칙)", () => {
    expect(SITE_DESCRIPTION).not.toMatch(/가장 짧은|가장 짧게/);
    expect(SITE_DESCRIPTION).toContain("추천");
  });
});

describe("metadata — 카톡 같은 미리보기 봇이 읽는 태그", () => {
  const og = siteMetadata.openGraph as { title?: unknown; description?: unknown; siteName?: unknown; locale?: unknown; type?: unknown; images?: unknown };

  it("제목 · 설명 · 사이트 이름 · 언어가 들어 있고, 검색용 설명(description)도 같은 글이다", () => {
    expect(siteMetadata.title).toBe(SITE_NAME);
    expect(siteMetadata.description).toBe(SITE_DESCRIPTION);
    expect(og.title).toBe(SITE_NAME);
    expect(og.description).toBe(SITE_DESCRIPTION);
    expect(og.siteName).toBe(SITE_NAME);
    expect(og.locale).toBe("ko_KR");
    expect(og.type).toBe("website");
  });

  it("그림은 1200×630 PNG이고, 주소는 metadataBase로 https 절대 주소가 된다", () => {
    expect(String(new URL(String(siteMetadata.metadataBase)))).toBe(`${SITE_URL}/`);
    expect(new URL(SITE_URL).protocol).toBe("https:");
    const images = og.images as { url: string; width: number; height: number; alt?: string }[];
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ url: OG_IMAGE_PATH, width: OG_IMAGE_SIZE.width, height: OG_IMAGE_SIZE.height });
    expect(images[0].alt?.length).toBeGreaterThan(0);
    expect(new URL(images[0].url, String(siteMetadata.metadataBase)).href).toBe(`${SITE_URL}${OG_IMAGE_PATH}`);
  });
});

describe("그림 파일 public/og.png", () => {
  it("PNG이고 크기가 1200×630이다", () => {
    const bytes = readFileSync(PNG);
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(bytes.readUInt32BE(16)).toBe(OG_IMAGE_SIZE.width);
    expect(bytes.readUInt32BE(20)).toBe(OG_IMAGE_SIZE.height);
  });

  it("너무 크지 않다 (미리보기 봇이 받기 쉽게 1MB 아래)", () => {
    expect(statSync(PNG).size).toBeLessThan(1024 * 1024);
  });
});

describe("접속 코드 없이 받는다", () => {
  beforeAll(() => {
    process.env.SESSION_SECRET = "test-secret";
    process.env.ACCESS_CODE = "test-code";
  });

  it("공개 경로 목록에 그림 주소가 있고, 이름만 비슷한 곳은 없다", () => {
    expect(isPublicPath(OG_IMAGE_PATH)).toBe(true);
    for (const path of ["/og", "/og.png.bak", "/og.pngx", "/og.png/x"]) expect(isPublicPath(path), path).toBe(false);
  });

  it("쿠키 없이 부르면 문지기가 통과시킨다", async () => {
    const res = await proxy(new NextRequest(`http://localhost${OG_IMAGE_PATH}`));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});
