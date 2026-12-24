import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { verifyAdminReferenceRequest } from "@/lib/admin-auth";
import { getPrisma } from "@/lib/prisma";
import { IMAGE_ID, badRequest, json, str } from "@/lib/refauto";
import { brokenWhy, isBroken, ITEMS_KEY, RUN_KEY, cleanConfig, summarize, totalOf, type Config, type Item, type Run } from "@/lib/virtual-lab";
import { AUTO_KEY, AUTO_OFF, nextAuto, openRuns, type Auto } from "@/lib/virtual-lab/auto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RUN_ID = /^[a-z0-9]{6,24}$/;
const MAX_OPEN = 5;

/** 예전에 '완료' 로 저장된, 하나도 못 잰 실험은 실패로 읽는다 */
const read = (r: Run): Run =>
  r.status === "done" && r.summary && isBroken(r.summary) ? { ...r, status: "failed", error: "영상을 하나도 재지 못했습니다. Mac 의 측정 프로그램이 멈췄어요. 조건별 정확도와는 관계없어요." } : r;

async function runs(): Promise<Run[]> {
  const rows = await getPrisma().refautoState.findMany({ where: { key: { startsWith: RUN_KEY } }, select: { value: true } });
  return rows.map((r) => read(r.value as unknown as Run)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
async function getRun(id: string): Promise<Run | null> {
  const r = await getPrisma().refautoState.findUnique({ where: { key: RUN_KEY + id } });
  return r ? read(r.value as unknown as Run) : null;
}
async function getAuto(): Promise<Auto> {
  const r = await getPrisma().refautoState.findUnique({ where: { key: AUTO_KEY } });
  return (r?.value as unknown as Auto) ?? AUTO_OFF;
}
async function addRun(config: Config, more: Partial<Run> = {}): Promise<Run> {
  const run: Run = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6).padEnd(4, "0"),
    config,
    status: "pending",
    total: totalOf(config),
    createdAt: new Date().toISOString(),
    ...more,
  };
  await put(RUN_KEY + run.id, run);
  return run;
}
/** Mac 이 할 실험(오래된 것부터). 비었고 자동 진행이 켜져 있으면 다음 실험을 만들어 준다 */
async function todo(code: string | null, version: string | null): Promise<Run[]> {
  const [all, auto] = await Promise.all([runs(), getAuto()]);
  if (code && (auto.code !== code || (version && auto.version !== version))) await put(AUTO_KEY, { ...auto, code, version: version ?? auto.version });
  const open = openRuns(all).reverse();
  if (open.length || !auto.on || !code) return open;
  const { next } = nextAuto(all, code, auto.since, version);
  return next ? [await addRun(next.config, { auto: true, code })] : [];
}
async function put(key: string, v: unknown) {
  const value = json(v) as Prisma.InputJsonValue;
  await getPrisma().refautoState.upsert({ where: { key }, update: { value }, create: { key, value } });
}

/** 실험 목록과 자동 진행 상태. ?id= 이면 그 실험과 영상별 결과 */
export async function GET(req: Request) {
  const authError = verifyAdminReferenceRequest(req);
  if (authError) return authError;
  try {
    const q = new URL(req.url).searchParams;
    const id = q.get("id");
    if (id) {
      const run = RUN_ID.test(id) ? await getRun(id) : null;
      if (!run) return NextResponse.json({ error: "없는 실험입니다." }, { status: 404 });
      const it = await getPrisma().refautoState.findUnique({ where: { key: ITEMS_KEY + id } });
      return NextResponse.json({ run, items: ((it?.value as { items?: Item[] } | null)?.items ?? []) as Item[] });
    }
    const [all, auto] = await Promise.all([runs(), getAuto()]);
    // 아직 git pull 하지 않은 Mac 이 부르는 옛 주소 — 끝난 것과 옛 코드가 모르는 자동 실험은 주지 않는다
    if (q.get("open")) return NextResponse.json({ runs: openRuns(all).filter((r) => !r.auto) });
    return NextResponse.json({ runs: all, auto });
  } catch (error) {
    console.error("virtual lab failed:", error);
    return NextResponse.json({ error: "실험 기록을 불러오지 못했습니다." }, { status: 500 });
  }
}

/**
 * 화면:  {op: "create", mode, goal, conds, sources} · {op: "remeasure", id} · {op: "auto", on}
 * Mac:   {op: "next", code, version} → {runs} · {op: "start", id, code} · {op: "finish", id, items, version, code} → {runs: 이어서 할 것} · {op: "fail", id, error, version, code}
 */
export async function POST(req: Request) {
  const authError = verifyAdminReferenceRequest(req);
  if (authError) return authError;
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return badRequest("본문이 JSON 이 아닙니다.");

  if (b.op === "auto") {
    const auto = await getAuto();
    const on = b.on === true;
    const next: Auto = { ...auto, on, since: on ? new Date().toISOString() : auto.since };
    await put(AUTO_KEY, next);
    return NextResponse.json({ auto: next });
  }
  if (b.op === "next") return NextResponse.json({ runs: await todo(str(b.code, 40), str(b.version, 40)) });

  if (b.op === "create" || b.op === "remeasure") {
    const all = await runs();
    if (openRuns(all).length >= MAX_OPEN)
      return badRequest("기다리는 실험이 이미 많습니다. 끝난 뒤 다시 눌러 주세요.");
    const old = b.op === "remeasure" ? all.find((r) => r.id === b.id) : null;
    const config = b.op === "remeasure" ? old?.config : cleanConfig(b);
    if (!config) return badRequest(b.op === "remeasure" ? "없는 실험입니다." : "조건을 하나 이상 골라 주세요.");
    return NextResponse.json({ run: await addRun(config, { from: old ? (old.from ?? old.id) : null }) });
  }

  const run = typeof b.id === "string" && RUN_ID.test(b.id) ? await getRun(b.id) : null;
  if (!run) return badRequest("없는 실험입니다.");
  const now = new Date().toISOString();
  if (b.op === "start") {
    if (run.status === "pending") await put(RUN_KEY + run.id, { ...run, status: "working", startedAt: now, code: str(b.code, 40) });
  } else if (b.op === "fail") {
    await put(RUN_KEY + run.id, { ...run, status: "failed", doneAt: now, error: str(b.error, 300) ?? "Mac 에서 실패했습니다.", version: str(b.version, 40), code: str(b.code, 40) ?? run.code });
  } else if (b.op === "finish") {
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 400) return badRequest("결과가 없습니다.");
    const items = b.items as Item[];
    // images: 하루 넘은 '안 쓰는 이미지' 지우기(refauto/sync)가 이 목록을 보고 남긴다
    const images = [...new Set(items.map((i) => i.imageId).filter((x): x is string => typeof x === "string" && IMAGE_ID.test(x)))];
    await put(ITEMS_KEY + run.id, { items, images });
    const summary = summarize(run.config, items);
    const at = { ...run, doneAt: now, version: str(b.version, 40), code: str(b.code, 40), summary };
    // 하나도 못 쟀으면 측정 프로그램 문제 — '끝남' 으로 두면 자동 진행이 헛돌고 모든 조건이 고칠 것으로 올라온다
    await put(RUN_KEY + run.id, isBroken(summary) ? { ...at, status: "failed", error: `영상 ${items.length}개를 하나도 재지 못했습니다. ${brokenWhy(items) ?? ""}`.trim() } : { ...at, status: "done", error: null });
    return NextResponse.json({ ok: true, runs: await todo(at.code, at.version) });
  } else return badRequest("op 가 잘못됐습니다.");
  return NextResponse.json({ ok: true });
}
