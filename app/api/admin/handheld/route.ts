import { NextResponse } from "next/server";
import { verifyAdminReferenceRequest } from "@/lib/admin-auth";
import { getPrisma } from "@/lib/prisma";
import { badRequest, json } from "@/lib/refauto";
import { HANDHELD_STATE_KEY, ITEMS, classify, type Overrides } from "@/lib/handheld-tests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ITEM_IDS = new Set(ITEMS.map((i) => i.id));

async function load(includeOld: boolean) {
  const prisma = getPrisma();
  const [videos, st] = await Promise.all([
    prisma.refautoVideo.findMany({
      where: { NOT: { file: { startsWith: "yt_" } } },
      orderBy: { createdAt: "desc" },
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
  const ov = ((st?.value ?? {}) as Overrides) || {};
  return { ...classify(videos, ov, { includeOld }), overrides: ov };
}

/** 손촬영 테스트 체크리스트: 항목별로 자동 분류한 영상과 결과. ?old=1 이면 예전 영상도 */
export async function GET(req: Request) {
  const authError = verifyAdminReferenceRequest(req);
  if (authError) return authError;
  try {
    const includeOld = new URL(req.url).searchParams.get("old") === "1";
    return NextResponse.json(await load(includeOld));
  } catch (error) {
    console.error("handheld tests failed:", error);
    return NextResponse.json({ error: "체크리스트를 불러오지 못했습니다." }, { status: 500 });
  }
}

/**
 * 사람이 고치기.
 *   {op: "done", item, value: boolean}            항목을 손으로 체크/해제
 *   {op: "add" | "remove", item, videoId}          이 영상을 이 항목에 넣기 / 이 항목에서 빼기
 *   {op: "reset", videoId}                         그 영상에 대한 손 수정 지우기 (자동 분류로)
 */
export async function POST(req: Request) {
  const authError = verifyAdminReferenceRequest(req);
  if (authError) return authError;
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return badRequest("본문이 JSON 이 아닙니다.");
  const op = b.op;
  const item = typeof b.item === "string" ? b.item : null;
  const videoId = typeof b.videoId === "string" ? b.videoId.slice(0, 100) : null;
  if (op !== "reset" && (!item || !ITEM_IDS.has(item))) return badRequest("항목이 없습니다.");

  const prisma = getPrisma();
  const st = await prisma.refautoState.findUnique({ where: { key: HANDHELD_STATE_KEY } });
  const ov: Overrides = JSON.parse(JSON.stringify(st?.value ?? {}));
  ov.done ??= {};
  ov.add ??= {};
  ov.remove ??= {};
  const without = (arr: string[] | undefined, x: string) => (arr ?? []).filter((y) => y !== x);

  if (op === "done") {
    if (b.value) ov.done[item!] = true;
    else delete ov.done[item!];
  } else if (op === "add" || op === "remove") {
    if (!videoId) return badRequest("영상이 없습니다.");
    const exists = await prisma.refautoVideo.findUnique({ where: { id: videoId }, select: { id: true } });
    if (!exists) return badRequest("없는 영상입니다.");
    const mine = op === "add" ? ov.add : ov.remove;
    const other = op === "add" ? ov.remove : ov.add;
    other[videoId] = without(other[videoId], item!);
    if (!other[videoId].length) delete other[videoId];
    mine[videoId] = [...without(mine[videoId], item!), item!];
  } else if (op === "reset") {
    if (!videoId) return badRequest("영상이 없습니다.");
    delete ov.add[videoId];
    delete ov.remove[videoId];
  } else {
    return badRequest("op 가 잘못됐습니다.");
  }

  await prisma.refautoState.upsert({
    where: { key: HANDHELD_STATE_KEY },
    create: { key: HANDHELD_STATE_KEY, value: json(ov) },
    update: { value: json(ov) },
  });
  return NextResponse.json({ ok: true });
}
