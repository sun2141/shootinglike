/**
 * 레퍼런스 킥 하나를 앱과 같은 측정 코드(lib/rearview)로 잰다. appmeasure.py 가 부른다.
 *
 *   npx tsx scripts/refauto/measure-kick.mts a.json [b.json …]      → a.json.result.json
 *
 * 앱에서는 사람이 공을 탭하고 골대를 확인하지만 여기서는 물어볼 사람이 없다. 그래서
 *   - 공: 파이썬이 찾은 멈춘 공 후보들에 앱의 원 맞춤을 해 보고, 테두리가 온전한 것부터 쓴다
 *   - 골대: 사람이 찍은 것 → 자동 찾기가 '확실' → (나눈 영상이면) 나눌 때 적어 둔 것 → 확실하지 않으면 골대 없이 잰 값과 맞을 때만 → 골대 없이
 */
import { readFileSync, writeFileSync } from "fs";
import { cropPrior, lensKey } from "../../lib/lens/profile";
import { analyzeRearview, type RearviewResult } from "../../lib/rearview/analyze";
import { detectGoal } from "../../lib/rearview/goal-detect";
import { goalInput, goalTapsOk, type GoalMode, type Pt } from "../../lib/rearview/goal-taps";
import { fitTappedBall, outerRim } from "../../lib/rearview/track";
import { NodeSource } from "../rearview-app/node-source";

interface Job {
  clip: string;
  /** 멈춘 공 후보: 장면 시각(초), 중심, 지름 (px). 앞에 있을수록 먼저 */
  balls: { t: number; u: number; v: number; d: number }[];
  /** 훑기에서 공이 움직이기 시작한 시각 (초). 모르면 null */
  tKick: number | null;
  /** 화면에서 공이 날아간 쪽 */
  aim: Pt;
  goalKind: "adult" | "youth";
  ballM: number;
  goal?: { pts: (Pt | null)[]; modes: GoalMode[] } | null;
  /** 사람이 장면을 보고 적은, 공이 골망·골대에 닿은 순간 (없으면 앱이 스스로 찾는다) */
  hit?: { t: number; at: "net" | "frame" } | null;
  /** 킥별로 나눈 영상에 적어 둔 골대. 자동 찾기가 확실하지 않을 때만 쓴다. 있으면 공 자리도 적어 둔 것이다 */
  given?: { pts: (Pt | null)[]; modes: GoalMode[] } | null;
}

/** 공 테두리가 이만큼은 한 원 위에 이어져야 공으로 본다 */
const RIM_OK = 0.45;
/** 찬 순간이 훑기와 이보다 다르면 다른 것을 잰 것이다 (초) */
const KICK_TOL = 0.35;
/** 두 번 잰 속도가 이 비율 안이면 같은 값으로 본다 */
const AGREE = 0.12;
const MAX_TRIES = 3;
const ok = (r: RearviewResult | null): r is RearviewResult & { speedKmh: number } => !!r && r.grade !== "failed" && r.speedKmh !== null;
/** 골대 없이 잰 값과 견줄 때는 같은 방법(궤적만)끼리 */
const flightKmh = (r: RearviewResult & { speedKmh: number }) => r.methods?.flight.kmh ?? r.speedKmh;
const near = (a: number, b: number) => Math.abs(a / b - 1) <= AGREE;

async function run(job: Job) {
  const src = new NodeSource(job.clip);
  const W = src.width, H = src.height;
  const focalPrior = cropPrior(lensKey(null, W, H)) ?? undefined;
  const frames = new Map<number, Uint8ClampedArray>();
  const frame = async (t: number) => {
    let px = frames.get(t);
    if (!px) {
      await src.scan(t, t, "full", (f) => {
        px ??= new Uint8ClampedArray(f.region(0, 0, W, H));
        return false;
      });
      if (!px) throw new Error("장면을 읽지 못했습니다");
      frames.set(t, px);
    }
    return px;
  };
  const crop = (px: Uint8ClampedArray) => (x0: number, y0: number, n: number) => {
    const box = new Uint8ClampedArray(4 * n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const X = x + x0, Y = y + y0;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        for (let c = 0; c < 4; c++) box[(y * n + x) * 4 + c] = px[(Y * W + X) * 4 + c];
      }
    return box;
  };

  // 공: 후보마다 앱의 원 맞춤 → 테두리가 온전한 순서
  const balls: { t: number; u: number; v: number; d: number; score: number }[] = [];
  for (const b of job.balls) {
    const reg = crop(await frame(b.t));
    // 후보에는 크기가 있으므로 그 원에서 바로 테두리를 맞춰 보고, 온전하지 않을 때만 앱처럼 둘레를 넓게 찾는다
    const direct = outerRim(reg, b, [W, H]);
    let best = direct;
    if (!direct || direct.score < 0.6) {
      const f = fitTappedBall(reg, [b.u, b.v], Math.max(30, 4 * b.d), [W, H]);
      const o = f && outerRim(reg, f, [W, H]);
      if (o && (!best || o.score > best.score)) best = o;
    }
    if (!best || best.score < RIM_OK || Math.hypot(best.u - b.u, best.v - b.v) > Math.max(b.d, best.d)) continue;
    balls.push({ t: b.t, u: best.u, v: best.v, d: best.d, score: best.score });
  }
  balls.sort((a, b) => b.score - a.score);
  if (!balls.length && job.given && job.balls.length) balls.push({ ...job.balls[0], score: 0 }); // 앱에서 사람이 크기를 맞춘 것과 같다
  if (!balls.length) return { error: "멈춘 공을 찾지 못함", stage: "ball" };

  const measure = async (b: (typeof balls)[0], g: Job["goal"]): Promise<RearviewResult> => {
    const gi = g ? goalInput(g.pts, g.modes) : { goal: [null, null, null, null], lines: undefined };
    const r = await analyzeRearview(src, { tapTime: b.t, goal: gi.goal, goalLines: gi.lines, aim: g ? undefined : job.aim, goalKind: job.goalKind, ball: b, ballM: job.ballM, heights: [], focalPrior, hit: (g && job.hit) || undefined });
    if (ok(r) && job.tKick !== null && (r.tKick === null || Math.abs(r.tKick - job.tKick) > KICK_TOL)) return { ...r, grade: "failed", reasons: ["찬 순간이 맞지 않음"] };
    return r;
  };

  let last: RearviewResult | null = null;
  for (const b of balls.slice(0, MAX_TRIES)) {
    const g = job.goal ? null : detectGoal(await frame(b.t), W, H);
    const auto = g && goalTapsOk(g.pts, g.modes) ? { pts: g.pts, modes: g.modes } : null;
    const goal = job.goal ?? (g?.sure ? auto : null) ?? job.given ?? auto;
    const sure = !!job.goal || !!g?.sure;
    const withGoal = goal ? await measure(b, goal) : null;
    // 벽에 맞아 못 재는 킥은 골대 없이 재도 마찬가지다 (앱과 같은 판정)
    if (withGoal?.wall && !ok(withGoal)) return { error: withGoal.reasons[0], stage: "wall", ball: b };
    // 다른 방법으로 한 번 더: 골대를 쓰지 않고
    const without = await measure(b, null);
    last = withGoal && sure ? withGoal : without;
    if (!goal && without.wall && !ok(without)) return { error: without.reasons[0], stage: "wall", ball: b };
    const agree = ok(withGoal) && ok(without) ? near(flightKmh(withGoal), without.speedKmh) : null;
    let pick: RearviewResult | null = null;
    let how = "";
    if (ok(withGoal) && sure) [pick, how] = [withGoal, job.goal ? "manual" : "sure"];
    else if (ok(withGoal) && agree) [pick, how] = [withGoal, "agree"];
    else if (ok(withGoal) && job.given) [pick, how] = [withGoal, "given"];
    else if (ok(without)) [pick, how] = [without, "none"];
    if (!pick || !ok(pick)) continue;
    // 골대가 없으면 견줄 것이 없다 → 다른 장면에서 맞춘 공으로 다시 재서 같은 값이 나오는지 본다
    let again: number | null = null;
    if (how === "none") {
      const same = (q: typeof b) => Math.hypot(q.u - b.u, q.v - b.v) < 0.6 * b.d && Math.abs(q.d / b.d - 1) < 0.25;
      const other = balls.find((q) => Math.abs(q.t - b.t) > 0.05 && same(q));
      const r = other ? await measure(other, null) : null;
      again = ok(r) ? r.speedKmh : null;
    }
    const c = pick.calib!.cam;
    const sh = pick.anchor?.shift ?? [0, 0];
    return {
      grade: pick.grade, reasons: pick.reasons, speedKmh: pick.speedKmh, speedRange: pick.speedRange, methods: pick.methods ?? null, elevDeg: pick.elevDeg, distanceM: pick.distanceM,
      goalHow: how, noGoalKmh: ok(without) ? without.speedKmh : null, againKmh: again, noGoal: !!pick.noGoal,
      goalCross: pick.goalCross, tKick: pick.tKick, motionPx: pick.cameraMotionPx,
      ball: b, goal: how === "none" ? null : goal, anchorT: pick.anchor?.t ?? b.t, shift: sh,
      cam: { f: c.f, R: [c.R.slice(0, 3), c.R.slice(3, 6), c.R.slice(6, 9)], t: c.t, size: [W, H] },
      fit: { P0: pick.fit!.P0, v0: pick.fit!.v0, dragK: pick.fit!.dragK, spin: pick.fit!.spin, rmsPx: pick.fit!.rmsPx, tSpan: pick.fit!.tSpan, path: pick.fit!.path },
      track: pick.track.map((p) => [p.t, p.u, p.v]),
    };
  }
  return { error: last?.reasons.at(-1) ?? "측정하지 못함", stage: "measure", ball: balls[0] };
}

for (const f of process.argv.slice(2)) {
  let out: unknown;
  try {
    out = await run(JSON.parse(readFileSync(f, "utf8")) as Job);
  } catch (e) {
    out = { error: (e as Error).message.split("\n")[0], stage: "program" };
  }
  writeFileSync(`${f}.result.json`, JSON.stringify(out));
}
