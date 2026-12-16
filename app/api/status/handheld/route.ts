import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { HANDHELD_STATE_KEY, classify, type Overrides } from "@/lib/handheld-tests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 손촬영 테스트 진행 — 공유 주소(/share/handheld)용, 토큰 없음.
 * 항목별 개수·판정만 (영상 id·파일 이름·속도·이미지는 없음). 자세한 건 /api/admin/handheld.
 */
export async function GET() {
  try {
    const prisma = getPrisma();
    const [videos, st] = await Promise.all([
      prisma.refautoVideo.findMany({
        where: { NOT: { file: { startsWith: "yt_" } } },
        select: {
          id: true,
          file: true,
          status: true,
          reason: true,
          info: true,
          createdAt: true,
          kicks: { select: { kick: true, status: true, speedKmh: true, reasons: true, data: true, overlayImageId: true } },
        },
      }),
      prisma.refautoState.findUnique({ where: { key: HANDHELD_STATE_KEY } }),
    ]);
    const { results } = classify(videos, ((st?.value ?? {}) as Overrides) || {});
    return NextResponse.json({
      results: results.map((r) => ({
        id: r.id,
        count: r.count,
        measured: r.measured,
        ok: r.ok,
        withRef: r.withRef,
        medianAbsErr: r.medianAbsErr,
        videos: [],
        done: r.done,
        verdict: r.verdict,
        manualDone: r.manualDone,
      })),
    });
  } catch (error) {
    console.error("handheld status failed:", error);
    return NextResponse.json({ error: "불러오지 못했습니다." }, { status: 500 });
  }
}
