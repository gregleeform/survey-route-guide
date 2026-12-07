// Design Ref: §7.6 링크 미리보기 — 카톡 등 대화방 카드에 뜨는 이름 · 설명 · 그림. 글은 이 파일 한 곳에 둔다.
// 설명은 최단을 단정하지 않고(3.2 문구 규칙), 접속 코드가 필요한 직원용임을 밝힌다(2026-12-07 사용자).

import type { Metadata } from "next";

export const SITE_URL = "https://gil-jabi.vercel.app";
export const SITE_NAME = "실태조사 길잡이";
export const SITE_DESCRIPTION = "엑셀 필지 목록으로 짧게 다닐 수 있는 방문 순서를 추천해요. 직원용 · 접속 코드 필요";

/** public/og.png — 접속 코드 없이 받는 공개 경로다(lib/core/publicPaths.ts) */
export const OG_IMAGE_PATH = "/og.png";
export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;
const OG_IMAGE_ALT = "실태조사 길잡이 — 엑셀 목록을 올리면 지도와 순서표로 방문 순서를 보여 주고, A4 인쇄 · 엑셀 · 휴대폰 내비로 내보내요";

export const siteMetadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
  openGraph: {
    type: "website",
    locale: "ko_KR",
    siteName: SITE_NAME,
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [{ url: OG_IMAGE_PATH, ...OG_IMAGE_SIZE, alt: OG_IMAGE_ALT }],
  },
};
