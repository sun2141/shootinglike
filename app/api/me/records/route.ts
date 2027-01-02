import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export const runtime = "nodejs";

/**
 * 회원 개인 기록.
 * GET    → { best, records } (최근 50개, 최신순)
 * POST   { kind, speedKmh, speedLo?, speedHi?, distM?, elevDeg?, grade?, clientKey, source?, measuredAt? } → 저장 (점 수정 시 같은 clientKey 로 갱신)
 * DELETE ?id= → 내 기록 하나 지우기
 * DELETE ?key=&memberId= → 점을 고쳐 다시 재니 기록으로 칠 수 없게 된 킥 지우기 (없으면 deleted 0)
 * 로그인하지 않았으면 401.
 */

const noStore = { "Cache-Control": "private, no-store" };
const KINDS = new Set(["freekick"]);
const SOURCES = new Set(["measure", "device-best"]);

const KEY = /^[\w.:-]{6,80}$/;

const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

const select = {
  id: true,
  kind: true,
  speedKmh: true,
  speedLo: true,
  speedHi: true,
  distM: true,
  elevDeg: true,
  grade: true,
  source: true,
  measuredAt: true,
} as const;

/** 회원, 또는 그대로 돌려줄 응답: 로그인 안 함 401, 확인 실패 503 (화면이 로그아웃으로 처리하지 않게) */
async function member(req: Request) {
  try {
    const me = await getMember(req.headers);
    return me ?? NextResponse.json({ error: "login_required" }, { status: 401, headers: noStore });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: noStore });
  }
}

export async function GET(req: Request) {
  const me = await member(req);
  if (me instanceof NextResponse) return me;
  const prisma = getPrisma();
  const where = { memberId: me.id, kind: "freekick" };
  const [best, records, groups] = await Promise.all([
    prisma.memberRecord.findFirst({ where, orderBy: [{ speedKmh: "desc" }, { measuredAt: "asc" }], select }),
    prisma.memberRecord.findMany({ where, orderBy: [{ measuredAt: "desc" }, { id: "desc" }], take: 50, select }),
    prisma.memberRecord.groupBy({ by: ["source"], where, _count: true, _avg: { speedKmh: true } }),
  ]);
  const measured = groups.find(g => g.source === "measure");
  const stats = {
    count: measured?._count ?? 0,
    average: measured?._avg.speedKmh ?? null,
    hasImported: groups.some(g => g.source === "device-best"),
  };
  return NextResponse.json({ memberId: me.id, best, records, stats }, { headers: noStore });
}

export async function POST(req: Request) {
  const me = await member(req);
  if (me instanceof NextResponse) return me;
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400, headers: noStore });
  }
  if (!b || typeof b !== "object") return NextResponse.json({ error: "bad_json" }, { status: 400, headers: noStore });
  if (b.memberId !== undefined && b.memberId !== me.id) return NextResponse.json({ error: "account_changed" }, { status: 409, headers: noStore });
  const kind = typeof b.kind === "string" && KINDS.has(b.kind) ? b.kind : null;
  const speedKmh = num(b.speedKmh, 5, 250);
  const clientKey = typeof b.clientKey === "string" && KEY.test(b.clientKey) ? b.clientKey : null;
  if (!kind || speedKmh === null || !clientKey) return NextResponse.json({ error: "bad_record" }, { status: 400, headers: noStore });
  const at = typeof b.measuredAt === "number" ? new Date(b.measuredAt) : new Date();
  const measuredAt = Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 864e5 ? new Date() : at;

  const imported = b.source === "device-best";
  const speedLo = num(b.speedLo, 0, 300);
  const speedHi = num(b.speedHi, 0, 300);
  if ((b.source !== undefined && !SOURCES.has(String(b.source))) ||
      imported !== clientKey.startsWith("device-best-") ||
      (!imported && (speedKmh <= 20 || speedKmh >= 160 ||
        (b.grade !== "measured" && b.grade !== "estimated"))) ||
      (imported && (speedKmh < 20 || speedKmh > 160)) ||
      (b.speedLo != null && (speedLo === null || speedLo > speedKmh)) ||
      (b.speedHi != null && (speedHi === null || speedHi < speedKmh))) {
    return NextResponse.json({ error: "bad_record" }, { status: 400, headers: noStore });
  }
  const values = {
    speedKmh, speedLo, speedHi,
    distM: num(b.distM, 0, 100),
    elevDeg: num(b.elevDeg, -30, 90),
    grade: !imported && typeof b.grade === "string" ? b.grade : null,
  };
  const prisma = getPrisma();
  const rec = await prisma.memberRecord.upsert({
    where: { memberId_clientKey: { memberId: me.id, clientKey } },
    update: imported ? {} : values,
    create: {
      ...values, memberId: me.id, kind, clientKey, measuredAt,
      source: imported ? "device-best" : "measure",
    },
    select,
  });
  return NextResponse.json({ record: rec }, { headers: noStore });
}

export async function DELETE(req: Request) {
  const me = await member(req);
  if (me instanceof NextResponse) return me;
  const q = new URL(req.url).searchParams;
  const clientKey = q.get("key");
  if (clientKey !== null) {
    if (!KEY.test(clientKey)) return NextResponse.json({ error: "bad_key" }, { status: 400, headers: noStore });
    if (q.get("memberId") !== me.id) return NextResponse.json({ error: "account_changed" }, { status: 409, headers: noStore });
    const { count } = await getPrisma().memberRecord.deleteMany({ where: { memberId: me.id, clientKey, source: "measure" } });
    return NextResponse.json({ deleted: count }, { headers: noStore });
  }
  const id = q.get("id");
  if (!id) return NextResponse.json({ error: "id_required" }, { status: 400, headers: noStore });
  const { count } = await getPrisma().memberRecord.deleteMany({ where: { id, memberId: me.id } });
  return NextResponse.json({ deleted: count }, { headers: noStore });
}
