/**
 * 정답을 아는 영상 하나를 앱과 같은 코드(lib/rearview)·같은 순서로 측정한다.
 * Mac 의 가상 영상 실험(scripts/virtual-lab/measure.mts)과 폰의 '내 폰 확인'(/phone-check)이 같이 쓴다.
 *
 * 앱 순서: 장면 고르기 → 골대 자동 찾기 → (확실하지 않은데 틀렸으면 사람이 고친다 = 정답 좌표) → 공 근처를 탭 → 공 원 맞춤 → 측정.
 * 자동 찾기가 '확실하다'고 하면 앱은 묻지 않고 넘어가므로, 틀려도 그대로 쓴다.
 */
import { analyzeRearview, type FrameSource } from "../rearview/analyze";
import { detectGoal } from "../rearview/goal-detect";
import { goalHeightPx, goalInput, goalTapsOk, type GoalMode, type Pt } from "../rearview/goal-taps";
import { fitTappedBall } from "../rearview/track";

export type Truth = {
  tap: number; width: number; height: number; goalKind: "adult" | "youth"; ballM: number;
  goal: Pt[]; modes?: GoalMode[]; ball: [number, number, number]; track: [number, number, number][] | null; speedKmh?: number; spec?: { lens?: number };
};
const r2 = (x: number) => Math.round(x * 100) / 100;

export async function measureClip(src: FrameSource, tr: Truth, { noGoal, ...opt }: { /** 골대가 안 보인다고 치고 '공이 날아간 쪽'만 눌러 잰다 */ noGoal?: boolean; focalPrior?: { ratio: number; sigma: number }; onProgress?: (stage: string, p: number) => void } = {}) {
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
  const gh = (!noGoal && goalHeightPx(pts, modes, H * 0.15)) || H * 0.15;
  const crop = (x0: number, y0: number, n: number) => {
    const box = new Uint8ClampedArray(4 * n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const X = x + x0, Y = y + y0;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        for (let c = 0; c < 4; c++) box[(y * n + x) * 4 + c] = (rgba as Uint8ClampedArray)[(Y * W + X) * 4 + c];
      }
    return box;
  };
  const fit = fitTappedBall(crop, [tr.ball[0] + 0.12 * tr.ball[2], tr.ball[1] - 0.1 * tr.ball[2]], gh, [W, H]);
  const ballAuto = !!fit;
  // 자동으로 못 맞추면 사람이 크기를 맞춘다 (정답 크기)
  const ball = ballAuto ? { u: fit!.u, v: fit!.v, d: fit!.d } : { u: tr.ball[0], v: tr.ball[1], d: tr.ball[2] };

  const gi = noGoal ? { goal: [null, null, null, null], lines: undefined } : goalInput(pts, modes);
  const mid = (k: 0 | 1, max: number) => Math.min(max - 1, Math.max(0, tr.goal.reduce((a, p) => a + p[k] / 4, 0)));
  const aim: Pt | undefined = noGoal ? [mid(0, W), mid(1, H)] : undefined;
  const r = await analyzeRearview(src, { tapTime: tr.tap, goal: gi.goal, goalLines: gi.lines, aim, goalKind: tr.goalKind, ball, ballM: tr.ballM, heights: [], ...opt });
  const sh = r.anchor?.shift ?? [0, 0];
  const track = r.track.map((p) => [Math.round(p.t * 1e4) / 1e4, r2(p.u - sh[0]), r2(p.v - sh[1])]);
  return {
    grade: r.grade, reasons: r.reasons, speedKmh: r.speedKmh, speedRange: r.speedRange, methods: r.methods, elevDeg: r.elevDeg, distanceM: r.distanceM,
    crossZ: r.goalCross?.z ?? null, crossX: r.goalCross?.x ?? null, tKick: r.tKick, motionPx: r2(r.cameraMotionPx / s), rmsPx: r.fit ? r2(r.fit.rmsPx) : null,
    focalRatio: r.calib ? r2(r.calib.cam.f / Math.max(W, H)) : null,
    goalAuto: { found: autoOk, sure: !!g?.sure, used: useAuto, errPx: goalErr === null ? null : r2(goalErr), pts: pts, modes },
    ballAuto: { found: ballAuto, errPx: r2(Math.hypot(ball.u - tr.ball[0], ball.v - tr.ball[1]) / s), sizeErr: r2((ball.d / tr.ball[2] - 1) * 100) },
    track,
  };
}
