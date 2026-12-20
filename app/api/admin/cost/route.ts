import { NextResponse } from "next/server";
import { verifyAdminReferenceRequest } from "@/lib/admin-auth";
import { neonCost } from "@/lib/neon-cost";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 관리자 대시보드: 이번 달 DB(Neon) 사용량·예상 비용. DB 에는 접속하지 않는다 (Neon API 만, 10분 캐시). */
export async function GET(req: Request) {
  const authError = verifyAdminReferenceRequest(req);
  if (authError) return authError;
  return NextResponse.json(await neonCost());
}
