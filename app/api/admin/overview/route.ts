import { NextResponse } from "next/server";
import { verifyAdminReferenceRequest } from "@/lib/admin-auth";
import { getPrisma } from "@/lib/prisma";
import { accuracyStats } from "@/lib/refauto";
import { readRun, RUN_KEY, type Run } from "@/lib/virtual-lab";
import { AUTO_KEY, AUTO_OFF, autoLine, codeHistory, evidence, findings, workOrder, type Auto } from "@/lib/virtual-lab/auto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 관리자 대시보드(/admin)용 한 번에 보는 현황: 표별 개수, DB 용량, 자동 분석 판정 분포, Mac 워커 상태.
 * 가벼운 count 몇 번이라 열 때마다 불러도 비용이 거의 없다.
 */
export async function GET(req: Request) {
  const authError = verifyAdminReferenceRequest(req);
  if (authError) return authError;

  try {
    const prisma = getPrisma();
    const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);
    const [
      analyses,
      analysesWeek,
      users,
      refs,
      refsActive,
      videos,
      kickGroups,
      editsPending,
      states,
      lastAnalysis,
      lastRef,
      dbSize,
      images,
      measured,
    ] = await Promise.all([
      prisma.analysis.count(),
      prisma.analysis.count({ where: { createdAt: { gte: weekAgo } } }),
      prisma.user.count(),
      prisma.referenceVideo.count(),
      prisma.referenceVideo.count({ where: { isActive: true } }),
      prisma.refautoVideo.count(),
      prisma.refautoKick.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.refautoEdit.count({ where: { status: { in: ["pending", "working"] } } }),
      // vlab-items(영상별 결과)는 크다 — 화면에 쓰는 줄만 읽는다
      prisma.refautoState.findMany({ where: { OR: [{ key: { in: ["worker", "heartbeat", "collector", "manual_refs", AUTO_KEY] } }, { key: { startsWith: RUN_KEY } }] } }),
      prisma.analysis.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
      prisma.referenceVideo.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
      prisma.$queryRaw<{ bytes: bigint }[]>`SELECT pg_database_size(current_database()) AS bytes`,
      prisma.$queryRaw<{ n: bigint; bytes: bigint }[]>`SELECT count(*) AS n, COALESCE(sum(octet_length(bytes)), 0) AS bytes FROM "RefautoImage"`,
      // 정답 비교용: 속도나 거리가 계산된 킥만 (몇백 건 이하)
      prisma.refautoKick.findMany({
        where: { OR: [{ speedKmh: { not: null } }, { distM: { not: null } }] },
        select: { kick: true, status: true, speedKmh: true, distM: true, data: true, video: { select: { file: true } } },
      }),
    ]);

    const kicks: Record<string, number> = {};
    for (const g of kickGroups) kicks[g.status] = g._count._all;
    const state = Object.fromEntries(states.map((s) => [s.key, s.value])) as Record<string, unknown>;
    const manualRefs = Array.isArray(state.manual_refs) ? state.manual_refs.length : 0;

    const runs = states.filter((s) => s.key.startsWith(RUN_KEY)).map((s) => readRun(s.value as unknown as Run)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const auto = (state[AUTO_KEY] as Auto | undefined) ?? AUTO_OFF;
    const found = findings(runs, auto.code);
    const todo = found.list.filter((f) => f.status !== "fixed");

    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      db: {
        bytes: Number(dbSize[0]?.bytes ?? 0),
        images: { count: Number(images[0]?.n ?? 0), bytes: Number(images[0]?.bytes ?? 0) },
      },
      records: { total: analyses, week: analysesWeek, users, last: lastAnalysis?.createdAt ?? null },
      references: { total: refs, active: refsActive, last: lastRef?.createdAt ?? null },
      refauto: { videos: videos, kicks, editsPending, manualRefs, worker: state.worker ?? null, heartbeat: state.heartbeat ?? null },
      collector: state.collector ?? null,
      accuracy: accuracyStats(measured),
      lab: {
        on: auto.on,
        auto: autoLine(runs, auto),
        code: auto.code ?? null,
        history: codeHistory(runs),
        good: found.good,
        total: found.total,
        todo: todo.length,
        fixed: found.list.length - todo.length,
        top: todo.slice(0, 3).map((f) => ({ key: f.key, title: f.title, evidence: evidence(f), med: f.now.med, level: f.level })),
        order: todo.length ? workOrder(found) : null,
      },
    });
  } catch (error) {
    console.error("admin overview failed:", error);
    return NextResponse.json({ error: "현황을 불러오지 못했습니다." }, { status: 500 });
  }
}
