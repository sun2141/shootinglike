import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { verifyAdminReferenceRequest } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 야구 공 검출기 실험 키트 (관리자만). 영상은 관리자 PC 의 폴더에서 브라우저가 직접 zip 에 넣는다.
// Statcast 정답은 내부 연구용이라 public/ 이 아닌 여기서만 내준다.
const FILES = ["detector.py", "truth.json", "GPT_PROMPT.md", "baseline_summary.csv"];

export async function GET(req: Request) {
  const authError = verifyAdminReferenceRequest(req);
  if (authError) return authError;
  const dir = path.join(process.cwd(), "lib", "experiments", "baseball");
  const files: Record<string, string> = {};
  for (const f of FILES) {
    files[f] = await readFile(path.join(dir, f), "utf8").catch(() => "");
    if (!files[f]) delete files[f];
  }
  return NextResponse.json({ files });
}
