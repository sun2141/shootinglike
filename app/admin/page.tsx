import type { Metadata } from "next";
import { getAdminReferenceTokenStatus } from "@/lib/admin-auth";
import AdminDashboard from "./AdminDashboard";

/**
 * 관리자 화면 입구 (대시보드). 사용자 화면(홈·측정·리더보드)에서는 링크하지 않는다.
 * 실제 권한은 API 쪽 `x-admin-token` 이 막는다 (`lib/admin-auth.ts`). 페이지 주소 목록은 docs/PAGES.md.
 */
export const dynamic = "force-dynamic";

// 이 화면에서 '홈 화면에 추가'하면 앱 대신 관리자 화면이 바로 열리도록 별도 manifest (public/admin.webmanifest)
export const metadata: Metadata = {
  title: "킥도사 관리",
  manifest: "/admin.webmanifest",
  appleWebApp: { capable: true, title: "킥도사 관리", statusBarStyle: "black-translucent" },
  robots: { index: false, follow: false },
};

export default function AdminHome() {
  const { configured, developmentOpen } = getAdminReferenceTokenStatus();
  return <AdminDashboard configured={configured} developmentOpen={developmentOpen} />;
}
