import type { Metadata } from "next";
import HandheldSheet from "@/components/admin/HandheldSheet";

/**
 * 손촬영 테스트 체크리스트 공유 주소 (토큰 없음). 항목·그림·찍는 법과 항목별 개수만 보인다 —
 * 파일 이름·영상·이미지·수정 기능은 관리자 화면(/admin/handheld)에만 있다.
 */
export const metadata: Metadata = {
  title: "킥도사 · 손촬영 테스트 체크리스트",
  description: "폰을 손에 들고 찍어 볼 구도와 방법",
  robots: { index: false, follow: false },
};

export default function HandheldSharePage() {
  return <HandheldSheet mode="public" />;
}
