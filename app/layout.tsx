import { Noto_Sans_KR } from "next/font/google";
import { siteMetadata } from "@/lib/core/ogMeta";
import "./globals.css";

// 글꼴은 빌드할 때 내려받아 이 서버에서 직접 내보낸다 (실행 중에 외부 글꼴 서버를 부르지 않는다)
const notoKr = Noto_Sans_KR({ variable: "--font-noto-kr", weight: ["400", "500", "700"], preload: false, display: "swap" });

// 링크 미리보기(카톡 등)에 뜨는 이름 · 설명 · 그림은 lib/core/ogMeta.ts에 있다 (DESIGN 7.6)
export const metadata = siteMetadata;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`${notoKr.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
