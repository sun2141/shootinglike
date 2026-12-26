import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { verifyAdminReferenceRequest } from "@/lib/admin-auth";
import { getPrisma } from "@/lib/prisma";
import { badRequest, json } from "@/lib/refauto";
import { cleanSession, FIELD_KEY, mergeSession, type Session } from "@/lib/field";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SESSIONS = 50;

/** 현장 스피드건 기록 전부 */
export async function GET(req: Request) {
  const authError = verifyAdminReferenceRequest(req);
  if (authError) return authError;
  try {
    const rows = await getPrisma().refautoState.findMany({ where: { key: { startsWith: FIELD_KEY } }, select: { value: true } });
    return NextResponse.json({ sessions: rows.map((r) => r.value as unknown as Session) });
  } catch (error) {
    console.error("field list failed:", error);
    return NextResponse.json({ error: "현장 기록을 불러오지 못했습니다." }, { status: 500 });
  }
}

/** {sessions} — 폰의 기록을 서버 것과 킥마다 합쳐 저장하고, 합친 것을 돌려준다 */
export async function POST(req: Request) {
  const authError = verifyAdminReferenceRequest(req);
  if (authError) return authError;
  const b = await req.json().catch(() => null);
  if (!b || !Array.isArray(b.sessions) || b.sessions.length > MAX_SESSIONS) return badRequest("본문이 잘못됐습니다.");
  const mine = (b.sessions as unknown[]).map(cleanSession);
  if (mine.some((s) => !s)) return badRequest("기록 모양이 잘못됐습니다.");
  try {
    const out = await getPrisma().$transaction(
      async (tx) => {
        const done: Session[] = [];
        for (const s of mine as Session[]) {
          const key = FIELD_KEY + s.id;
          // 두 기기가 동시에 보내도 한쪽 킥이 사라지지 않게 이 기록을 잠그고 합친다
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
          const old = await tx.refautoState.findUnique({ where: { key } });
          const next = old ? mergeSession(old.value as unknown as Session, s) : s;
          const value = json(next) as unknown as Prisma.InputJsonValue;
          await tx.refautoState.upsert({ where: { key }, update: { value }, create: { key, value } });
          done.push(next);
        }
        return done;
      },
      { timeout: 15000 },
    );
    return NextResponse.json({ sessions: out });
  } catch (error) {
    console.error("field save failed:", error);
    return NextResponse.json({ error: "현장 기록을 저장하지 못했습니다." }, { status: 500 });
  }
}
