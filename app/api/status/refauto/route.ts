import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { accuracyStats } from "@/lib/refauto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 레퍼런스 자동 작업 현황 — 숫자와 상태만 (파일 이름·영상 제목·기기 이름·폴더 경로·이미지는 없음).
 * 토큰 없이 읽을 수 있어서 매일 오전 요약(Claude 예약 작업)이 이 주소 하나로 현황을 본다.
 * 자세한 내용·수정은 /admin (토큰 필요). 판단 기준은 app/admin/StatusNow.tsx 의 buildStatus 와 맞춘다.
 */
type Worker = { at?: string; seconds?: number; cv?: string; cv_expected?: string | null };
type Heartbeat = { at?: string; usb?: boolean; paused?: boolean };
type Collector = { at?: string; totals?: { seen?: number; downloaded?: number }; queue?: number; last?: { new?: number; downloaded?: number; waiting?: number; errors?: string[] } };

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

export async function GET() {
  try {
    const prisma = getPrisma();
    const now = Date.now();
    const dayAgo = new Date(now - 24 * HOUR);
    const [videos, videosNew, kicksUpdated, kickGroups, editsPending, editsDone, states, lastProcessed, measured] = await Promise.all([
      prisma.refautoVideo.count(),
      prisma.refautoVideo.count({ where: { createdAt: { gte: dayAgo } } }),
      prisma.refautoKick.count({ where: { updatedAt: { gte: dayAgo } } }),
      prisma.refautoKick.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.refautoEdit.count({ where: { status: { in: ["pending", "working"] } } }),
      prisma.refautoEdit.count({ where: { status: "done", doneAt: { gte: dayAgo } } }),
      prisma.refautoState.findMany({ where: { key: { in: ["worker", "heartbeat", "collector"] } } }),
      prisma.refautoVideo.findFirst({ where: { processedAt: { not: null } }, orderBy: { processedAt: "desc" }, select: { processedAt: true } }),
      prisma.refautoKick.findMany({
        where: { OR: [{ speedKmh: { not: null } }, { distM: { not: null } }] },
        select: { kick: true, status: true, speedKmh: true, distM: true, data: true, video: { select: { file: true } } },
      }),
    ]);
    const st = Object.fromEntries(states.map((s) => [s.key, s.value])) as Record<string, unknown>;
    const w = (st.worker ?? null) as Worker | null;
    const hb = (st.heartbeat ?? null) as Heartbeat | null;
    const c = (st.collector ?? null) as Collector | null;

    const age = (iso?: string) => (iso ? now - new Date(iso).getTime() : Infinity);
    const wAge = age(w?.at);
    const hAge = age(hb?.at);
    const cAge = age(c?.at);
    const hbFresh = hAge < 45 * MIN; // Mac 은 서버에 30분마다만 연락한다
    const analyzing = wAge < 45 * MIN || (hb?.usb === true && !hb?.paused && hAge < 90 * MIN);
    const collectorAlive = cAge < 7 * HOUR;
    let state: "running" | "paused" | "usb_missing" | "mac_off" | "never";
    if (!w && !hb && !c) state = "never";
    else if (hbFresh && hb?.paused) state = "paused";
    else if ((hbFresh && hb?.usb === false) || (!analyzing && !hbFresh && collectorAlive)) state = "usb_missing";
    else if (analyzing) state = "running";
    else state = "mac_off";
    const lastSeen = [w?.at, hb?.at, c?.at].filter(Boolean).sort().pop() ?? null;

    const kicks: Record<string, number> = {};
    for (const g of kickGroups) kicks[g.status] = g._count._all;
    const acc = accuracyStats(measured);

    return NextResponse.json({
      generatedAt: new Date(now).toISOString(),
      state, // running · paused · usb_missing · mac_off · never
      lastSeenAt: lastSeen,
      worker: { lastRunAt: w?.at ?? null, lastRunSeconds: w?.seconds ?? null, cvMismatch: Boolean(w?.cv && w?.cv_expected && w.cv !== w.cv_expected) },
      heartbeat: hb ? { at: hb.at ?? null, usb: hb.usb ?? null, paused: hb.paused ?? null } : null,
      lastProcessedAt: lastProcessed?.processedAt ?? null,
      videos,
      kicks,
      last24h: { newVideos: videosNew, updatedKicks: kicksUpdated, editsDone },
      todo: { review: kicks.review ?? 0, editsPending },
      collector: c
        ? {
            at: c.at ?? null,
            seen: c.totals?.seen ?? 0,
            downloaded: c.totals?.downloaded ?? 0,
            queue: c.queue ?? 0,
            lastNew: c.last?.new ?? 0,
            lastDownloaded: c.last?.downloaded ?? 0,
            waitingForUsb: c.last?.waiting ?? 0,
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
