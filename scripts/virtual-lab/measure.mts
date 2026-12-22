/**
 * 실험 영상 하나를 앱과 같은 코드(lib/rearview)·같은 순서로 측정해 json 으로 낸다.
 *
 *   npx tsx scripts/virtual-lab/measure.mts a.mp4 [b.mp4 …]     (a.mp4.json 정답이 옆에 있어야 함 → a.mp4.result.json)
 *
 * 앱 순서: 장면 고르기 → 골대 자동 찾기 → (확실하지 않은데 틀렸으면 사람이 고친다 = 정답 좌표) → 공 근처를 탭 → 공 원 맞춤 → 측정.
 * 자동 찾기가 '확실하다'고 하면 앱은 묻지 않고 넘어가므로, 틀려도 그대로 쓴다.
 */
import { readFileSync, writeFileSync } from "fs";
import { analyzeRearview } from "../../lib/rearview/analyze";
import { detectGoal } from "../../lib/rearview/goal-detect";
import { goalHeightPx, goalInput, goalTapsOk, type GoalMode, type Pt } from "../../lib/rearview/goal-taps";
import { fitRestBall, toGray } from "../../lib/rearview/track";
import { NodeSource } from "../rearview-app/node-source";

type Truth = {
  tap: number; width: number; height: number; goalKind: "adult" | "youth"; ballM: number;
  goal: Pt[]; modes?: GoalMode[]; ball: [number, number, number]; track: [number, number, number][] | null;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

async function one(file: string) {
  const tr = JSON.parse(readFileSync(`${file}.json`, "utf8")) as Truth;
  const src = new NodeSource(file);
  const W = src.width, H = src.height, s = Math.max(W, H) / 1920;
  let rgba: Uint8ClampedArray | null = null;
  await src.scan(tr.tap, tr.tap, "full", (f) => {
    rgba ??= new Uint8ClampedArray(f.region(0, 0, W, H));
  });
  if (!rgba) throw new Error("장면을 읽지 못했습니다");

  // 골대. 화면 밖 모서리(한쪽 잘림)는 정답에서도 '안 보임'
  const inside = (p: Pt) => p[0] >= 0 && p[0] < W && p[1] >= 0 && p[1] < H;
  const tModes: GoalMode[] = tr.modes ?? tr.goal.map((p) => (inside(p) ? "corner" : "none"));
  const tPts: (Pt | null)[] = tr.goal.map((p, i) => (tModes[i] === "none" ? null : p));
  for (const [i, j] of [[2, 3], [3, 2]]) {
    // 크로스바가 화면 끝에서 잘렸으면 사람은 보이는 끝을 찍는다
    if (tModes[i] !== "none" || tModes[j] !== "corner") continue;
    const a = tr.goal[j], b = tr.goal[i], x = b[0] < 0 ? 1 : W - 2;
    tPts[i] = [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
    tModes[i] = "edge";
  }
  const g = detectGoal(rgba, W, H);
  const autoOk = !!g && goalTapsOk(g.pts, g.modes);
  let goalErr: number | null = null;
  if (g && autoOk) {
    const es = g.pts.flatMap((p, i) => (p && g.modes[i] === "corner" ? [Math.hypot(p[0] - tr.goal[i][0], p[1] - tr.goal[i][1])] : []));
    goalErr = es.length ? Math.max(...es) / s : null;
  }
  const useAuto = autoOk && (g!.sure || (goalErr !== null && goalErr <= 12));
  const pts = useAuto ? g!.pts : tPts, modes = useAuto ? g!.modes : tModes;

  // 공: 사람이 조금 빗겨 탭한다고 보고 앱의 원 맞춤을 그대로
  const gh = goalHeightPx(pts, modes, H * 0.15) || H * 0.15;
  const R = Math.round(Math.max(40, 0.35 * gh));
  const x0 = Math.round(tr.ball[0] + 0.12 * tr.ball[2]) - R, y0 = Math.round(tr.ball[1] - 0.1 * tr.ball[2]) - R;
  const box = new Uint8ClampedArray(4 * R * R * 4);
  for (let y = 0; y < 2 * R; y++)
    for (let x = 0; x < 2 * R; x++) {
      const X = x + x0, Y = y + y0;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      for (let c = 0; c < 4; c++) box[(y * 2 * R + x) * 4 + c] = (rgba as Uint8ClampedArray)[(Y * W + X) * 4 + c];
    }
  const fit = fitRestBall(toGray(box, 2 * R, 2 * R), R, R, Math.max(3, 0.03 * gh), 0.3 * gh);
  const ballAuto = !!fit && fit.d > 0.08 * gh && fit.d < 0.7 * gh;
  // 자동으로 못 맞추면 사람이 크기를 맞춘다 (정답 크기)
  const ball = ballAuto ? { u: fit!.u + x0, v: fit!.v + y0, d: fit!.d } : { u: tr.ball[0], v: tr.ball[1], d: tr.ball[2] };

  const gi = goalInput(pts, modes);
  const r = await analyzeRearview(src, { tapTime: tr.tap, goal: gi.goal, goalLines: gi.lines, goalKind: tr.goalKind, ball, ballM: tr.ballM, heights: [] });
  const sh = r.anchor?.shift ?? [0, 0];
  const track = r.track.map((p) => [Math.round(p.t * 1e4) / 1e4, r2(p.u - sh[0]), r2(p.v - sh[1])]);
  return {
    grade: r.grade, reasons: r.reasons, speedKmh: r.speedKmh, speedRange: r.speedRange, elevDeg: r.elevDeg, distanceM: r.distanceM,
    crossZ: r.goalCross?.z ?? null, crossX: r.goalCross?.x ?? null, tKick: r.tKick, motionPx: r2(r.cameraMotionPx / s), rmsPx: r.fit ? r2(r.fit.rmsPx) : null,
    focalRatio: r.calib ? r2(r.calib.cam.f / Math.max(W, H)) : null,
    goalAuto: { found: autoOk, sure: !!g?.sure, used: useAuto, errPx: goalErr === null ? null : r2(goalErr), pts: pts, modes },
    ballAuto: { found: ballAuto, errPx: r2(Math.hypot(ball.u - tr.ball[0], ball.v - tr.ball[1]) / s), sizeErr: r2((ball.d / tr.ball[2] - 1) * 100) },
    track,
  };
}

for (const f of process.argv.slice(2)) {
  let out: unknown;
  try {
    out = await one(f);
  } catch (e) {
    out = { error: (e as Error).message.split("\n")[0] };
  }
  writeFileSync(`${f}.result.json`, JSON.stringify(out));
}
