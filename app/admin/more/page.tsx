import type { Metadata } from "next";
import { getAdminReferenceTokenStatus } from "@/lib/admin-auth";
import AdminMore from "./AdminMore";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "도구와 설정 | 킥도사 관리", robots: { index: false, follow: false } };

export default function AdminMorePage() {
  const { configured, developmentOpen } = getAdminReferenceTokenStatus();
  return <AdminMore configured={configured} developmentOpen={developmentOpen} />;
}
