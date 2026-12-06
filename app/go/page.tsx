import type { Metadata } from "next";
import NavList from "@/components/go/NavList";

// Design Ref: §3.4 · 7.1 — 휴대폰 내비 목록. 동선은 주소의 # 뒤에만 있어 서버는 빈 틀만 보낸다
export const metadata: Metadata = { title: "내비 목록 · 실태조사 길잡이" };

export default function GoPage() {
  return <NavList />;
}
