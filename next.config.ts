import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  // '내 폰 확인' 샘플 영상은 그 화면에서만 받는다 (앱 설치 때 모두에게 미리 받게 하지 않음)
  globPublicPatterns: ["*", "!(phone-check)/**"],
  disable: process.env.NODE_ENV === "development",
});

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  // 야구 실험 키트 (관리자 API 가 읽어 내줌)
  outputFileTracingIncludes: {
    "/api/admin/experiments/baseball": ["./lib/experiments/baseball/**/*"],
  },
  // NOTE: COOP/COEP 헤더는 설정하지 않는다. cross-origin isolation이 켜지면 MediaPipe WASM/
  // 모델을 CDN에서 받아오는 요청과 service worker가 서빙하는 워커 청크 로딩이 막힌다.
};

export default withSerwist(nextConfig);
