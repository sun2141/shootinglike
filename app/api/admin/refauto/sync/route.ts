import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { verifyAdminReferenceRequest } from "@/lib/admin-auth";
import { getPrisma } from "@/lib/prisma";
import { badRequest, json, num, str, type SyncKick, type SyncVideo } from "@/lib/refauto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Mac 워커 → 계산 결과 올리기.
 *   {videos: SyncVideo[], state?: {worker: {...}, manual_refs: [...], collector: {...}, heartbeat: {...}}}
 *   (collector = 유튜브 수집 현황, heartbeat = Mac 워커가 5분마다 살아 있음·USB 있음/없음·일시정지)
 * 영상 단위로 통째로 바꾼다(그 영상의 킥 목록 = 보낸 것). 이미 등록한 referenceId 는 유지.
 */
export async function POST(req: Request) {
  const authError = verifyAdminReferenceRequest(req);
  if (authError) return authError;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return badRequest("본문이 JSON 이 아닙니다.");
  const prisma = getPrisma();
  const videos: SyncVideo[] = Array.isArray(body.videos) ? body.videos.slice(0, 50) : [];

  let n = 0;
  for (const v of videos) {
    const id = str(v?.id, 64);
    const file = str(v?.file, 300);
    if (!id || !file) continue;
    const processedAt = v.processedAt ? new Date(v.processedAt) : null;
    const videoData = {
      file,
      status: str(v.status, 40) ?? "unknown",
      reason: str(v.reason, 500),
      meta: json(v.meta ?? null) as Prisma.InputJsonValue,
      info: json(v.info ?? null) as Prisma.InputJsonValue,
      processedAt: processedAt && !Number.isNaN(processedAt.getTime()) ? processedAt : null,
    };
    const kicks: SyncKick[] = Array.isArray(v.kicks) ? v.kicks.slice(0, 20) : [];

    await prisma.$transaction(async (tx) => {
      await tx.refautoVideo.upsert({ where: { id }, update: videoData, create: { id, ...videoData } });
      const old = await tx.refautoKick.findMany({ where: { videoId: id } });
      // 화면에서 확정·제외를 눌렀는데 Mac 이 아직 반영하지 않은 킥: Mac 이 보낸 옛 판정으로 덮어쓰지 않는다
      // (Mac 이 계산하는 동안 누른 제외가 '확인 필요'로 되돌아가던 문제)
      const decided = new Map<number, string>();
      const openEdits = await tx.refautoEdit.findMany({
        where: { videoId: id, action: { in: ["accept", "reject"] }, status: { in: ["pending", "working"] } },
        orderBy: { createdAt: "asc" },
      });
      for (const e of openEdits) decided.set(e.kick, e.action === "accept" ? "manual" : "rejected");
      const keepRef = new Map(old.map((k) => [k.kick, k.referenceId]));
      // 화면에서 입력한 정답(truth·penalty)은 Mac 이 아직 모르는 사이에 다시 올려도 지워지지 않게 남긴다
      const keepTruth = new Map<number, Record<string, unknown>>();
      for (const k of old) {
        const d = (k.data as Record<string, unknown> | null) ?? {};
        if (d.truth !== undefined || d.penalty !== undefined) keepTruth.set(k.kick, { truth: d.truth ?? null, penalty: d.penalty ?? null, t_kick: d.t_kick });
      }
      const sent = new Set<number>();
      for (const k of kicks) {
        const kick = Math.round(Number(k.kick));
        if (!Number.isFinite(kick) || kick < 1) continue;
        sent.add(kick);
        const kd: Record<string, unknown> = { ...((k.data as Record<string, unknown> | null) ?? {}) };
        const prev = keepTruth.get(kick);
        const sameKick = prev && (typeof prev.t_kick !== "number" || typeof kd.t_kick !== "number" || Math.abs(prev.t_kick - (kd.t_kick as number)) < 0.4);
        if (prev && sameKick && kd.truth === undefined && kd.penalty === undefined) {
          kd.truth = prev.truth;
          kd.penalty = prev.penalty;
        }
        const human = decided.get(kick);
        const data = {
          status: human ?? str(k.status, 40) ?? "review",
          source: human ? "manual" : (str(k.source, 40) ?? "auto"),
          reasons: json(k.reasons ?? []) as Prisma.InputJsonValue,
          notes: json(k.notes ?? []) as Prisma.InputJsonValue,
          speedKmh: num(k.speedKmh),
          elevDeg: num(k.elevDeg),
          distM: num(k.distM),
          rmsPx: num(k.rmsPx),
          trackPoints: num(k.trackPoints) === null ? null : Math.round(Number(k.trackPoints)),
          data: json(kd) as Prisma.InputJsonValue,
          overlayImageId: str(k.overlayImageId, 40),
          frameImageId: str(k.frameImageId, 40),
          candidateFrames: json(k.candidateFrames ?? []) as Prisma.InputJsonValue,
        };
        await tx.refautoKick.upsert({
          where: { videoId_kick: { videoId: id, kick } },
          update: data,
          create: { videoId: id, kick, ...data, referenceId: keepRef.get(kick) ?? null },
        });
      }
      const stale = old.filter((k) => !sent.has(k.kick)).map((k) => k.id);
      if (stale.length) await tx.refautoKick.deleteMany({ where: { id: { in: stale } } });
    });
    n += 1;
  }

  if (body.state && typeof body.state === "object") {
    for (const key of ["worker", "manual_refs", "collector", "heartbeat"] as const) {
      if (body.state[key] === undefined) continue;
      const value = json(body.state[key]) as Prisma.InputJsonValue;
      await prisma.refautoState.upsert({ where: { key }, update: { value }, create: { key, value } });
    }
  }
  // 다시 계산으로 어떤 킥도 안 쓰게 된 이미지·영상은 지운다 (하루 넘은 것만 — 올리는 중인 것은 건드리지 않음)
  await prisma
    .$executeRawUnsafe(
      `delete from "RefautoImage" i where i."createdAt" < now() - interval '1 day' and not exists (
         select 1 from "RefautoKick" k where i.id in (k."overlayImageId", k."frameImageId", k.data->'clip'->>'imageId')
           or coalesce(k."candidateFrames",'[]'::jsonb) @> jsonb_build_array(jsonb_build_object('imageId', i.id)))
         and not exists (select 1 from "RefautoVideo" v where v.info->'clip'->>'imageId' = i.id)
         and not exists (select 1 from "RefautoState" s where s.key like 'vlab-items:%' and s.value->'images' @> to_jsonb(i.id))`
    )
    .catch(() => 0);
  return NextResponse.json({ synced: n });
}
