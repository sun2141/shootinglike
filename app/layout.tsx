import type { Metadata, Viewport } from "next";
import { Anton, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { HAND_BOOT_SCRIPT } from "@/lib/hand";
import { HandAsk } from "@/components/thumb/HandAsk";

/**
 * 글꼴: 본문·한글은 Pretendard (CDN 의 동적 서브셋 — 화면에 쓰인 글자 조각만 받아 휴대폰 데이터가 적다),
 * 속도 숫자와 홈 제목은 Anton(전광판, font-num), 관리자 화면의 코드·숫자는 JetBrains Mono.
 */
const PRETENDARD = "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css";

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

const anton = Anton({ weight: "400", subsets: ["latin"], variable: "--font-anton", display: "swap" });

export const metadata: Metadata = {
  title: "킥도사 Kick Guru - 프리킥·구속 측정",
  description: "영상 하나로 프리킥 구속과 궤적을 재는 앱",
  applicationName: "킥도사 Kick Guru",
  // iOS 홈 화면 추가: 주소창 없이 앱처럼 열리고, 아이콘 아래 이름은 '킥도사'.
  // 아이콘(180px)은 app/apple-icon.png 파일 규칙으로 자동 연결된다.
  appleWebApp: {
    capable: true,
    title: "킥도사",
    // 'black': 상태바(시계·배터리)를 검은 띠로 따로 두고 화면은 그 아래부터 그린다.
    // black-translucent 는 화면이 상태바 밑까지 올라가 맨 위 단계 표시가 가려지고 흐려졌다
    // (iOS 26 에서 safe-area-inset-top 이 0 으로 오는 경우가 있어 여백으로 비켜 가기도 못 믿음).
    statusBarStyle: "black",
  },
  // Next 는 표준 mobile-web-app-capable 만 내보내므로, 구형 iOS 용 이름도 함께 둔다.
  other: { "apple-mobile-web-app-capable": "yes" },
};

// 노치·홈 바 영역까지 쓰고(safe-area 로 비켜 감), 확대로 한 화면 틀이 깨지지 않게
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b1410",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" data-hand="right" className={anton.variable} suppressHydrationWarning>
      <head>
        {/* 저장된 손(왼엄지/오른엄지)과 로그인 표시를 그리기 전에 붙여 깜박임 없게 */}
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
