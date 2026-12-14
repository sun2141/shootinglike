import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { accuracyStats } from "@/lib/refauto";
import { workerVerdict, type WorkerPing, type WorkerRun } from "@/lib/refauto-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 레퍼런스 자동 작업 현황 — 숫자와 상태만 (파일 이름·영상 제목·기기 이름·이미지는 없음).
 * 토큰 없이 읽을 수 있어서 매일 요약(예약 작업)이 이 주소 하나로 현황을 본다.
 * 자세한 내용·수정은 /admin (토큰 필요).
 */
export async function GET() {
  try {
    const prisma = getPrisma();
    const dayAgo = new Date(Date.now() - 24 * 3600 * 1000);
    const [videos, videosNew, kicksNew, kickGroups, editsPending, editsDone, states, lastProcessed, measured] = await Promise.all([
      prisma.refautoVideo.count(),
      prisma.refautoVideo.count({ where: { createdAt: { gte: dayAgo } } }),
      prisma.refautoKick.count({ where: { updatedAt: { gte: dayAgo } } }),
      prisma.refautoKick.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.refautoEdit.count({ where: { status: "pending" } }),
      prisma.refautoEdit.count({ where: { status: "done", doneAt: { gte: dayAgo } } }),
      prisma.refautoState.findMany({ where: { key: { in: ["worker", "worker_ping", "collector"] } } }),
      prisma.refautoVideo.findFirst({ where: { processedAt: { not: null } }, orderBy: { processedAt: "desc" }, select: { processedAt: true } }),
      prisma.refautoKick.findMany({
        where: { OR: [{ speedKmh: { not: null } }, { distM: { not: null } }] },
        select: { kick: true, status: true, speedKmh: true, distM: true, data: true, video: { select: { file: true } } },
      }),
    ]);
    const state = Object.fromEntries(states.map((s) => [s.key, s.value])) as Record<string, unknown>;
    const worker = (state.worker ?? null) as WorkerRun | null;
    const ping = (state.worker_ping ?? null) as WorkerPing | null;
    const now = Date.now();
    const verdict = workerVerdict(worker, ping, now);

    const kicks: Record<string, number> = {};
    for (const g of kickGroups) kicks[g.status] = g._count._all;

    type C = { at?: string; totals?: Record<string, number>; queue?: number; last?: { new?: number; downloaded?: number; errors?: string[] } };
    const c = (state.collector ?? null) as C | null;
    const acc = accuracyStats(measured);

    return NextResponse.json({
      generatedAt: new Date(now).toISOString(),
      worker: { ...verdict, lastRunAt: worker?.at ?? null, lastRunSeconds: worker?.seconds ?? null, pingStatus: ping?.status ?? null },
      lastProcessedAt: lastProcessed?.processedAt ?? null,
      videos,
      kicks,
      last24h: { newVideos: videosNew, updatedKicks: kicksNew, editsDone },
      todo: { review: kicks.review ?? 0, editsPending },
      collector: c
        ? {
            at: c.at ?? null,
            seen: c.totals?.seen ?? 0,
            downloaded: c.totals?.downloaded ?? 0,
            queue: c.queue ?? 0,
            lastNew: c.last?.new ?? 0,
            lastDownloaded: c.last?.downloaded ?? 0,
            lastErrors: (c.last?.errors ?? []).slice(0, 5),
          }
        : null,
      accuracy: {
        radar: { n: acc.radar.all.n, bias: acc.radar.all.bias, sureN: acc.radar.sure.n, sureBias: acc.radar.sure.bias },
        penalty: { n: acc.penalty.n, bias: acc.penalty.bias },
      },
    });
  } catch (error) {
    console.error("refauto status failed:", error);
    return NextResponse.json({ error: "현황을 불러오지 못했습니다." }, { status: 500 });
  }
}
