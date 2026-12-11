import type { Metadata } from "next";
import { enabledProviders } from "@/lib/auth";
import { MyRecords } from "./MyRecords";

export const metadata: Metadata = { title: "내 기록 · 킥도사" };
// 어떤 로그인 수단이 켜졌는지는 배포 환경 변수로 정해진다 — 요청 때 읽는다
export const dynamic = "force-dynamic";

export default function MePage() {
  return <MyRecords providers={enabledProviders()} />;
}
