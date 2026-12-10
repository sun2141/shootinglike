import { MetadataRoute } from "next";

// 홈 화면 추가 시 앱 이름·아이콘·전체화면 실행. 아이콘은 scripts/icons/make-icons.mjs 로 만든다.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Freekick Master",
    short_name: "Freekick",
    description: "Analyze your freekick speed and posture in 30 seconds",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
