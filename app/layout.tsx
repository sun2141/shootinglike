import type { Metadata, Viewport } from "next";
import { JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { HAND_BOOT_SCRIPT } from "@/lib/hand";
import { HandAsk } from "@/components/thumb/HandAsk";

/**
 * 글꼴: 본문·한글은 Pretendard (CDN 의 동적 서브셋 — 화면에 쓰인 글자 조각만 받아 휴대폰 데이터가 적다),
 * 숫자·코드 표시는 JetBrains Mono, 홈 영문 제목은 Anton (app/page.tsx).
 */
const PRETENDARD = "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css";

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Freekick Master",
  description: "AI-powered freekick analysis app",
  applicationName: "Freekick Master",
  // iOS 홈 화면 추가: 주소창 없이 앱처럼 열리고, 아이콘 아래 이름은 'Freekick'.
  // 아이콘(180px)은 app/apple-icon.png 파일 규칙으로 자동 연결된다.
  appleWebApp: {
    capable: true,
    title: "Freekick",
    statusBarStyle: "black-translucent",
  },
  // Next 는 표준 mobile-web-app-capable 만 내보내므로, 구형 iOS 용 이름도 함께 둔다.
  other: { "apple-mobile-web-app-capable": "yes" },
};

// 노치·홈 바 영역까지 쓰고(safe-area 로 비켜 감), 확대로 한 화면 틀이 깨지지 않게
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0a0a0a",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" data-hand="right" suppressHydrationWarning>
      <head>
        {/* 저장된 손(왼엄지/오른엄지)을 그리기 전에 붙여 깜박임 없게 */}
        <script dangerouslySetInnerHTML={{ __html: HAND_BOOT_SCRIPT }} />
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
        <link rel="stylesheet" href={PRETENDARD} crossOrigin="anonymous" />
      </head>
      <body className={`${jetbrainsMono.variable} antialiased`}>
        {children}
        <HandAsk />
      </body>
    </html>
  );
}
