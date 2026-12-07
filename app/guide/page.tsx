import type { Metadata } from "next";
import GuideHome from "@/components/guide/GuideHome";
import GuideShell from "@/components/guide/GuideShell";
import { CHAPTER_BODIES } from "@/components/guide/Chapters";

// Design Ref: §7.5 — 사용법 화면. 접속 코드 없이 열린다(5.1 ④, proxy의 공개 경로). 요청 정보를 쓰지 않아 빌드 때 정적으로 만들어진다
export const metadata: Metadata = { title: "사용법 · 실태조사 길잡이" };

export default function GuidePage() {
  return <GuideShell home={<GuideHome />} bodies={CHAPTER_BODIES} />;
}
