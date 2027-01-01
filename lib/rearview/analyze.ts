/**
 * 대각선 뒤에서 찍은 프리킥 — 전체 흐름 (브라우저·Node 공용, 프레임 공급만 다르다).
 *
 *   1. 보정: 사용자가 찍은 골대 네 모서리 + 멈춘 공 (+ 선택: 사람 키) → 카메라
 *   2. 킥 순간: 멈춘 공 자리가 바뀌기 시작하는 시각 (저해상도로 빠르게)
 *   3. 추적: 킥 전후 3초만 원본 해상도 관심 영역으로 공을 따라감 (조금 흔들리면 평행이동, 손에 들고 찍었으면 회전까지 되돌림 — stabilize.ts)
 *   4. 궤적: 중력+항력+회전 3D 궤적 맞춤 → 속도·발사각·골라인 높이
 *   5. 범위: 초점거리 1σ 범위 양 끝 카메라로 다시 맞춰 속도 범위
 *
 * 모든 계산은 사용자 기기에서 끝난다. 서버로는 결과 숫자만 간다.
 */
import { calibrate, goalInfoOk, isPartialGoal, type CalibResult, type GoalLines, type HeightObs } from './calibrate';
import { goalObject, type GoalKind, type Vec3 } from './camera';
import type { Cam } from './camera';
import { calibrateNoGoal, fitNoGoal, speedWith, type NoGoalInput } from './no-goal';
import { fitArrival } from './arrival';
import { SPEED_METHOD, type HitAt, type Methods, type MethodSpeed, type SpeedMethod } from './method';
import { fitFlight, positionAt, speedSpread, refitSpeed, type FitResult } from './physics';
import { SteadySource } from './stabilize';
import { WallWatch } from './wall';
import { BallTracker, brightness, centerOf, KickFinder, LOW_RES_FLOOR, NEAR_M, maxChroma, outerRim, type GrayImage, type TrackPoint } from './track';

export interface FrameAccess {
  /** 영상 시각(초) */
  t: number;
  /** 처리 해상도 좌표의 사각형 RGBA (바깥은 0) */
  region(x: number, y: number, w: number, h: number): Uint8ClampedArray | Uint8Array;
  /** 흔들림 추정용 저해상도 명도 (가로 THUMB_W) */
  thumb(): GrayImage;
}

export interface ScanStats {
  frames: number;
  /** 건너뛴 프레임 비율 (0~1) */
  dropped: number;
}

export interface FrameSource {
  /** 처리 해상도 */
  width: number;
  height: number;
  duration: number;
  /**
   * t0~t1 구간 프레임을 차례로 넘겨준다 (t0 순간에 보이는 프레임부터).
   * quality 'fast' 는 빠르게(프레임을 좀 건너뛰어도 됨), 'full' 은 모든 프레임, 'slow' 는 기기가 느릴 때 다시 읽기.
   */
  scan(
    t0: number,
    t1: number,
    /** exact: 한 장씩 탐색 (가장 느리지만 그림과 시각이 확실히 맞는다) */
    quality: 'fast' | 'full' | 'slow' | 'exact',
    /** false 를 돌려주면 거기서 멈춘다 */
    cb: (f: FrameAccess) => void | boolean,
    onProgress?: (p: number) => void,
  ): Promise<ScanStats>;
}

export const THUMB_W = 480;

export interface RearviewInput {
  /** 골대·공을 찍은 장면의 시각 (킥 전, 공이 멈춰 있는 장면) */
  tapTime: number;
  /** 왼쪽 아래, 오른쪽 아래, 오른쪽 위, 왼쪽 위 (처리 해상도 px). 안 보이는(잘리거나 가려진) 모서리는 null */
  goal: ([number, number] | null)[];
  /** 모서리가 안 보일 때 대신 찍은 '기둥·크로스바가 보이는 끝' */
  goalLines?: GoalLines;
  goalKind: GoalKind;
  /** 골대가 안 보일 때(goal 이 모두 null): 화면에서 공이 날아간 쪽. 골대 없이 공 크기와 떨어지는 모양으로 잰다 (no-goal.ts) */
  aim?: [number, number];
  /** 멈춘 공: 중심과 지름 (처리 해상도 px) */
  ball: { u: number; v: number; d: number };
  ballM: number;
  heights: HeightObs[];
  /**
   * 초점거리 사전값 (영상 긴 변 대비). 비우면 폰 메인 카메라 기본값 0.74 ± 0.08.
   * 레퍼런스(속도를 아는 영상)로 기기별 값을 확인했다면 좁은 σ 로 넘긴다.
   */
  focalPrior?: { ratio: number; sigma: number };
  /** 대표 속도를 어느 방법으로 낼지 (기본 SPEED_METHOD). 두 방법의 값은 늘 methods 에 함께 담는다 */
  method?: SpeedMethod;
  /** 사람이 장면을 보고 적은, 공이 골망·골대에 닿은 순간. 비우면 스스로 찾는다 */
  hit?: { t: number; at: HitAt };
  onProgress?: (stage: string, p: number) => void;
}

/** rough(대략): 공이 잠깐만 보여 넓은 범위로만 말할 수 있음 */
export type Grade = 'measured' | 'estimated' | 'rough' | 'failed';

export interface RearviewResult {
  grade: Grade;
  reasons: string[];
  speedKmh: number | null;
  /** 1σ 범위 */
  speedRange: [number, number] | null;
  /** 방법마다의 속도 */
  methods?: Methods | null;
  elevDeg: number | null;
  /** 공 → 골라인 거리 (m) */
  distanceM: number | null;
  /** 골대 없이 잰 결과 — 거리·골라인 높이가 없고, 계산한 골대도 그리지 않는다 */
  noGoal?: boolean;
  /** 골라인을 지날 때 높이·가로 위치 (m) — 골대 기준 */
  goalCross: { x: number; z: number; t: number } | null;
  /** 잡은 공이 골라인 근처까지 이어졌는지 — 아니면 골라인 높이는 앞 구간으로 내다본 값 */
  crossSeen?: boolean;
  tKick: number | null;
  track: TrackPoint[];
  fit: FitResult | null;
  calib: CalibResult | null;
  cameraMotionPx: number;
  timings: Record<string, number>;
  /** 진단: 멈춘 공 자리가 바뀌기 시작한 시각, 추적기가 잡은 원래 점들 */
  debug?: { tStart: number | null; raw: TrackPoint[]; stop: string };
  /**
   * 차기 직전 장면으로 다시 맞춰 계산했으면 그 장면 시각과, 처음 장면 → 그 장면으로 화면이 밀린 양 (px).
   * 결과 그림은 이 장면 위에 그려야 맞는다.
   */
  anchor?: { t: number; shift: [number, number] };
  /** 공이 벽(더미)에 맞은 순간과, 맞기 전에 공을 본 장면 수. 맞은 뒤의 점은 계산에서 뺐다 */
  wall?: { t: number; seen: number } | null;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

// ------------------------------------------------------------ 흔들림 (평행이동, 소수 px)
/** 가장자리 여백 — 이보다 크게 움직였다고는 보지 않는다 (저해상도 px) */
const SHIFT_MAX = 14;
type Rect = [number, number, number, number];

function sad(a: GrayImage, b: GrayImage, dx: number, dy: number, ex: Rect | null): number {
  const w = a.width;
  const h = a.height;
  const m = SHIFT_MAX + 2;
  let s = 0;
  let n = 0;
  for (let y = m; y < h - m; y += 3) {
    const yy = y + dy;
    if (yy < 0 || yy >= h) continue;
    const inEx = !!ex && y >= ex[1] && y < ex[3];
    for (let x = m; x < w - m; x += 3) {
      if (inEx && x >= ex![0] && x < ex![2]) continue;
      const xx = x + dx;
      if (xx < 0 || xx >= w) continue;
      s += Math.abs(a.data[y * w + x] - b.data[yy * w + xx]);
      n++;
    }
  }
  return n ? s / n : Infinity;
}

/**
 * ref 를 (dx,dy) 옮기면 cur 과 맞는다. 공이 날아가는 영역(exclude)은 빼고 나머지 화면 전체로 본다.
 * (한쪽 가장자리만 쓰면 차는 사람이 그쪽으로 들어올 때 사람을 따라가 버린다)
 */
export function estimateShiftSub(ref: GrayImage, cur: GrayImage, guess: [number, number], exclude: Rect | null): [number, number] {
  const lim = (v: number) => Math.max(-SHIFT_MAX, Math.min(SHIFT_MAX, v));
  const g0: [number, number] = [Number.isFinite(guess[0]) ? guess[0] : 0, Number.isFinite(guess[1]) ? guess[1] : 0];
  // 관심 영역이 화면 대부분이면 빼지 않는다 (남는 곳이 너무 적다)
  const ex = exclude && (exclude[2] - exclude[0]) * (exclude[3] - exclude[1]) < 0.75 * ref.width * ref.height ? exclude : null;
  let bx = Math.round(lim(g0[0]));
  let by = Math.round(lim(g0[1]));
  // 거친 탐색 (±6, 2px) → 세밀 (±2, 1px)
  let best = Infinity;
  const cx0 = bx;
  const cy0 = by;
  for (let dy = cy0 - 6; dy <= cy0 + 6; dy += 2) {
    for (let dx = cx0 - 6; dx <= cx0 + 6; dx += 2) {
      if (Math.abs(dx) > SHIFT_MAX || Math.abs(dy) > SHIFT_MAX) continue;
      const c = sad(ref, cur, dx, dy, ex);
      if (c < best) {
        best = c;
        bx = dx;
        by = dy;
      }
    }
  }
  const cx = bx;
  const cy = by;
  for (let dy = cy - 2; dy <= cy + 2; dy++) {
    for (let dx = cx - 2; dx <= cx + 2; dx++) {
      if (Math.abs(dx) > SHIFT_MAX || Math.abs(dy) > SHIFT_MAX) continue;
      const c = sad(ref, cur, dx, dy, ex);
      if (c < best) {
        best = c;
        bx = dx;
        by = dy;
      }
    }
  }
  if (!Number.isFinite(best)) return g0;
  // 포물선으로 소수 px
  const sub = (cm: number, c0: number, cp: number) => {
    if (!Number.isFinite(cm) || !Number.isFinite(cp)) return 0;
    const den = cm - 2 * c0 + cp;
    return den > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (cm - cp)) / den)) : 0;
  };
  const sx = sub(sad(ref, cur, bx - 1, by, ex), best, sad(ref, cur, bx + 1, by, ex));
  const sy = sub(sad(ref, cur, bx, by - 1, ex), best, sad(ref, cur, bx, by + 1, ex));
  return [bx + sx, by + sy];
}

// ------------------------------------------------------------ 본 흐름
/**
 * 사용자가 고른 장면이 킥보다 한참 앞이면(손에 든 폰이 그사이 움직이고, 차는 사람이 공 앞을 지나간다)
 * 한 번 계산해 찬 순간을 찾은 뒤, 차기 직전 장면으로 골대·공 점을 옮겨 다시 계산한다.
 * 사용자가 직접 '차기 직전'을 고른 것과 같은 효과.
 */
export async function analyzeRearview(src: FrameSource, inp: RearviewInput): Promise<RearviewResult> {
  // 1) 장면을 한 장씩 탐색해(재생보다 느리지만 어느 폰에서나 같은 그림) 찬 순간을 대충 찾는다.
  //    그사이 화면이 흔들렸으면 거기서 멈추고, 흔들림을 없앤 그림으로 처음부터 다시 본다
  let coarse = await findKickCoarse(src, inp, HANDHELD_PX * (Math.max(src.width, src.height) / 1920));
  let steady: SteadySource | null = null;
  const f = coarse.shaky ? calibrated(src, inp)?.cam.f : undefined;
  if (f) {
    steady = await SteadySource.create(src, inp.tapTime, f, farLimit(inp));
    if (steady) coarse = await findKickCoarse(steady, inp);
  }
  const { tStart: tCoarse, samples } = coarse;
  if (tCoarse === null || tCoarse - inp.tapTime < ANCHOR_GAP) return analyzeOnce(steady ?? src, inp, steady);
  // 2) 차기 직전 장면으로 골대·공 점을 옮겨 계산
  const anchorAt = async (tA: number): Promise<RearviewResult> => {
    const near = samples.filter((q) => q.t <= tA + 1e-3).pop() ?? samples[0];
    // 대충 찾을 때는 1/15초마다만 봤다 — 옮길 장면의 흔들림을 정확히 잰다
    if (steady) await steady.scan(tA, tA, 'full', () => false);
    // 흔들림을 없앤 영상이면 점마다 그 장면에서 실제로 보이는 자리로, 아니면 화면이 밀린 만큼
    const mv = (p: [number, number]): [number, number] => (steady ? steady.toFrame(p, tA) : [p[0] + near.shift[0], p[1] + near.shift[1]]);
    const goal = inp.goal.map((p) => (p ? mv(p) : null));
    const lines = inp.goalLines
      ? (Object.fromEntries(Object.entries(inp.goalLines).map(([k, v]) => [k, v?.map(mv)])) as GoalLines)
      : undefined;
    // 공: 밀린 자리에서 테두리를 다시 찾아 중심을 맞춘다. 크기는 고른 장면에서 맞춘(또는 사람이 고친) 값을 그대로 —
    // 차기 직전에는 발이 테두리를 가려 다르게 잡힐 수 있다. 이상하면 옮긴 값 그대로
    const at = [inp.ball.u + near.drift[0], inp.ball.v + near.drift[1]] as [number, number];
    const [u, v] = steady ? mv(at) : at;
    let ball = { u, v, d: inp.ball.d };
    await src.scan(tA, tA, 'full', (f) => {
      const b = outerRim((x, y, n) => f.region(x, y, n, n), ball, [src.width, src.height]);
      if (b && Math.hypot(b.u - ball.u, b.v - ball.v) < 0.25 * ball.d && Math.abs(b.d / ball.d - 1) < 0.1) ball = { u: b.u, v: b.v, d: ball.d };
      return false;
    });
    const moved = { ...inp, tapTime: tA, goal, goalLines: lines, ball, aim: inp.aim && mv(inp.aim) };
    const own = steady && f ? await SteadySource.create(src, tA, f, farLimit(moved)) : null;
    const r = await analyzeOnce(own ?? src, moved, own);
    const c: [number, number] = [src.width / 2, src.height / 2];
    const m = mv(c);
    return { ...r, anchor: { t: tA, shift: [m[0] - c[0], m[1] - c[1]] } };
  };
  let tA = Math.max(inp.tapTime, tCoarse - ANCHOR_BEFORE);
  let second = await anchorAt(tA);
  // 대충 찾은 순간은 차는 사람 발이 공을 가린 때부터일 수 있다 — 정밀하게 찾은 순간이 한참 뒤면 한 번 더 당긴다
  const fine = second.debug?.tStart;
  if (fine != null && fine - tA > ANCHOR_REFINE) {
    tA = fine - ANCHOR_BEFORE;
    const third = await anchorAt(tA);
    if (third.grade !== 'failed' || second.grade === 'failed') second = third;
  }
  // 벽에 맞아 못 재는 킥은 다른 장면으로 다시 재도 마찬가지다
  if (second.grade !== 'failed' || second.wall) return second;
  // 3) 안 되면 사용자가 고른 장면 그대로
  const first = await analyzeOnce(steady ?? src, inp, steady);
  if (first.grade !== 'failed') return first;
  return second.track.length > first.track.length ? second : first;
}

/** 궤적을 맞추는 데 필요한 가장 적은 점 수 */
const MIN_TRACK = 10;
/** 골라인까지 거리의 이 비율보다 멀리서 맞아야 벽으로 본다 (arrival.ts 의 FAR 와 같다) */
const WALL_MIN = 0.35;
/** 여기까지는 폰 바로 앞 공일 수도 있다 (m) — 화각이 25% 틀려도 들어온다 */
const NEAR_ALSO = 5;
/** 공 윤곽의 크기가 궤적의 거리에서 보일 크기와 맞는 점만 (크기를 못 잰 점은 그대로 둔다) */
function rightSize(cam: Cam, fit: FitResult, track: TrackPoint[], ballM: number): TrackPoint[] {
  const ratio = track.map((p) => (p.center ? (2 * p.center[2] * cam.depth(positionAt(fit, p.t))) / (cam.f * ballM) : null));
  const known = ratio.filter((v): v is number => v !== null).sort((a, b) => a - b);
  if (known.length < 15) return track;
  // 번짐·압축으로 전체가 조금 크거나 작게 잡히는 것은 빼고 본다
  const mid = known[Math.floor(known.length / 2)];
  // 작게 보이는 공은 윤곽이 화소 한 칸만 달라도 비율이 크게 바뀐다
  return track.filter((p, i) => ratio[i] === null || Math.abs(ratio[i]! / mid - 1) < Math.max(SIZE_TOL, 1 / p.center![2]));
}
/** 날아가는 공의 크기가 궤적의 거리에서 보일 크기와 다른 배수 (1 = 같음, 크든 작든 1 보다 크게) */
function offSize(cam: Cam, fit: FitResult, track: TrackPoint[], ballM: number): number {
  const k = track.map((p) => ((p.center ? 2 * p.center[2] : p.dia) * cam.depth(positionAt(fit, p.t))) / (cam.f * ballM)).sort((a, b) => a - b)[track.length >> 1];
  return Math.max(k, 1 / k);
}
/**
 * 골대가 없으면 거리를 따로 견줄 것이 없어, 엉뚱한 해가 화면 궤적에는 맞을 수 있다. 그래서 더 깐깐하게 본다.
 * 공 크기: 제대로 잰 영상은 0.9~1.21 배, 84% 빠르게 나온 해는 1.44 배. 궤적 오차: 제대로 잰 영상은 2.0 px 까지, 45% 느린 해는 2.8 px
 */
const NO_GOAL_SIZE = 1.28;
const NO_GOAL_ROUGH = 2.5;
/** 윤곽 크기가 이 비율 넘게 다르면 온전한 공이 아니다 */
const SIZE_TOL = 0.12;
/** 궤적 오차가 이보다 크면(1920 기준 px) 공이 아닌 것이 섞였다. 제대로 따라간 영상은 어두워도 1.5 아래다 */
const ROUGH = 3;
/** 골라인을 지날 때보다 이만큼 넘게 먼저 끊겼으면 가려서 놓친 것으로 보고 다시 따라가 본다 (초) */
const CUT_MIN = 0.3;
/** 화면에서 잰 공 지름이 틀릴 수 있는 비율 — 골대가 없으면 거리가 모두 공 크기에서 나온다 */
const BALL_SIZE_ERR = 0.03;
/** 비행이 너무 짧게 잡혀 속도를 믿을 수 없는지 */
const tooShort = (fit: FitResult) => fit.nUsed < 12 || fit.tSpan < 0.3;
/** 점 오차에서 오는 속도 범위 = 이 배수 × 1σ */
const SPREAD = 1.5;
/** 그 범위가 속도의 이 비율을 넘으면 '대략' */
const ROUGH_MIN = 0.1;
/** 범위 위아래의 비가 이보다 크면 대략이라고도 말하지 않는다 (예: 55~110) */
const RANGE_MAX = 2;
/** 다른 토막의 속도 오차가 이 비율 아래여야 온전한 비행 대신 쓴다 */
const SURER = 0.7;
/** 대략 계산에 필요한 최소 점 수 */
const ROUGH_TRACK = 8;
/** 궤적으로 거꾸로 셈한 찬 순간이 공 자리가 바뀌기 시작한 때보다 이보다 이르면 공이 아니다 (초) */
const EARLY_MAX = 0.1;
/** 화면이 이보다 많이 움직이면 손에 든 것으로 보고 흔들림을 없앤다 (px, 긴 변 1920 기준) */
const HANDHELD_PX = 3;
/** 무늬를 맞추지 못한 장면이 이 비율을 넘으면 흔들림을 없애지 못한 것으로 본다 */
const LOST_MAX = 0.2;

/** 골대 없이 재는 입력이면 그 모양으로, 아니면 null */
const withoutGoal = (src: FrameSource, inp: RearviewInput): NoGoalInput | null =>
  inp.aim && inp.goal.every((p) => !p) ? { width: src.width, height: src.height, ball: inp.ball, ballM: inp.ballM, aim: inp.aim, focalPrior: inp.focalPrior } : null;

const calibrated = (src: FrameSource, inp: RearviewInput) => {
  const ng = withoutGoal(src, inp);
  return ng ? calibrateNoGoal(ng) : calibrate({ ...inp, width: src.width, height: src.height });
};

/** 흔들림을 잴 때 쓸 화면의 아래 끝 (px): 골대 아래로 골대 높이의 30%. 그보다 아래 땅은 폰에 가까워 따로 밀린다 */
function farLimit(inp: RearviewInput): number {
  if (inp.aim && inp.goal.every((p) => !p)) return inp.aim[1] + 0.15 * Math.max(0, inp.ball.v - inp.aim[1]);
  const ys = [...inp.goal, ...Object.values(inp.goalLines ?? {}).flat()].flatMap((p) => (p ? [p[1]] : []));
  const lo = Math.max(...ys);
  return lo + 0.3 * (lo - Math.min(...ys));
}

/** 다시 맞춘 장면 → 정밀하게 찾은 찬 순간이 이보다 멀면 한 번 더 당긴다 (초) */
const ANCHOR_REFINE = 0.3;

/** 찬 순간을 대충 찾는 간격 (초) — 한 장씩 탐색 */
const COARSE_STEP = 1 / 15;

interface CoarseKick {
  /** 찬 순간 (못 찾았으면 null) */
  tStart: number | null;
  /** 화면이 많이 움직여 도중에 멈췄다 */
  shaky: boolean;
  /** 장면마다: 고른 장면 → 그 장면의 화면 밀림(처리 px), 멈춘 공이 밀린 양 */
  samples: { t: number; shift: [number, number]; drift: [number, number] }[];
}

/** shakyPx: 화면이 이보다 많이 움직이면 거기서 멈춘다 */
async function findKickCoarse(src: FrameSource, inp: RearviewInput, shakyPx = Infinity): Promise<CoarseKick> {
  const half = Math.max(3, Math.round(inp.ball.d * 0.45));
  const reach = Math.max(6, Math.round(inp.ball.d));
  const ts = THUMB_W / src.width;
  let finder: KickFinder | null = null;
  let refThumb: GrayImage | null = null;
  let shift: [number, number] = [0, 0];
  const samples: CoarseKick['samples'] = [];
  const end = src.duration - 0.02;
  for (let t = inp.tapTime; t <= end; t += COARSE_STEP) {
    let stop = false;
    let shaky = false;
    await src.scan(t, t, 'full', (f) => {
      const th = f.thumb();
      if (!refThumb) refThumb = th;
      else shift = estimateShiftSub(refThumb, th, shift, null);
      if (!finder) finder = new KickFinder(ballBox(f, inp.ball, half), half, reach);
      else {
        finder.push(f.t, ballBox(f, inp.ball, half + reach));
        // 차는 사람이 공 옆에 서서 잠깐 가려도 찬 것으로 보지 않게 — 1.5초 넘게 계속 비어야 멈춘다
        if (finder.goneFor() > 1.5) stop = true;
      }
      shaky = Math.hypot(shift[0], shift[1]) / ts > shakyPx;
      samples.push({ t: f.t, shift: [shift[0] / ts, shift[1] / ts], drift: (finder as KickFinder).drift });
    });
    inp.onProgress?.(src instanceof SteadySource ? '손떨림 없애며 차는 순간 찾는 중' : '차는 순간 찾는 중', Math.min(1, (t - inp.tapTime) / Math.max(0.5, end - inp.tapTime)));
    if (shaky) return { tStart: null, shaky, samples };
    if (stop) break;
  }
  return { tStart: (finder as KickFinder | null)?.result() ?? null, shaky: false, samples };
}

function ballBox(f: FrameAccess, ball: { u: number; v: number }, r: number): Float32Array {
  const n = 2 * r + 1;
  const rgba = f.region(Math.round(ball.u) - r, Math.round(ball.v) - r, n, n);
  const g = new Float32Array(n * n);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return g;
}

/** 고른 장면 → 찬 순간이 이보다 멀면 차기 직전으로 다시 맞춘다 (초) */
const ANCHOR_GAP = 0.45;
/** 찬 순간 몇 초 앞 장면을 쓸지 */
const ANCHOR_BEFORE = 0.2;

/** steady: src 가 흔들림을 없앤 영상이면 그것 */
async function analyzeOnce(src: FrameSource, inp: RearviewInput, steady: SteadySource | null = null): Promise<RearviewResult> {
  const timings: Record<string, number> = {};
  const W = src.width;
  const H = src.height;
  const s = Math.max(W, H) / 1920;
  const reasons: string[] = [];
  const fail = (why: string, extra: Partial<RearviewResult> = {}): RearviewResult => ({
    grade: 'failed',
    reasons: [...reasons, why],
    speedKmh: null,
    speedRange: null,
    elevDeg: null,
    distanceM: null,
    goalCross: null,
    tKick: null,
    track: [],
    fit: null,
    calib: null,
    cameraMotionPx: 0,
    timings,
    ...extra,
  });

  // 1) 보정
  let t = now();
  inp.onProgress?.('카메라 맞추는 중', 0);
  const noGoal = withoutGoal(src, inp);
  if (!noGoal && !goalInfoOk(inp.goal, inp.goalLines)) {
    return fail('골대 기둥 하나는 땅에 닿는 곳부터 꼭대기까지 보여야 하고, 크로스바도 조금은 보여야 합니다.');
  }
  const partial = isPartialGoal(inp.goal);
  const calib = calibrated(src, inp);
  timings.calib = now() - t;
  if (!calib) return fail(noGoal ? '공 크기로 카메라를 맞추지 못했습니다. 공 원을 공에 딱 맞춰 주세요.' : '골대로 카메라를 맞추지 못했습니다. 모서리를 다시 찍어 주세요.');
  const d = calib.diag;
  const goalErr = d.goalPx.filter((v): v is number => v !== null);
  if (goalErr.some((v) => v > 12 * s)) reasons.push('골대 모서리가 서로 맞지 않습니다 (찍은 위치나 골대 규격을 확인해 주세요)');
  if (d.goalLinePx !== null && d.goalLinePx > 8 * s) reasons.push('기둥·크로스바 끝으로 찍은 점이 골대와 맞지 않습니다 (찍은 위치 확인)');
  for (const h of d.heights) {
    if (h.ratio < 0.9 || h.ratio > 1.1) reasons.push(`${h.name} 키가 화면과 ${Math.round(Math.abs(h.ratio - 1) * 100)}% 어긋납니다 (발·머리 위치 확인)`);
  }
  if (d.ballRatio !== null && (d.ballRatio < 0.7 || d.ballRatio > 1.4)) reasons.push('공 크기가 골대와 맞지 않습니다 (공 원 크기 확인)');
  const P0 = d.ballPos as Vec3;
  const distanceM = noGoal ? null : -P0[1];
  if (distanceM !== null && !(distanceM > 5 && distanceM < 45)) return fail(`공 → 골라인 거리가 ${distanceM.toFixed(1)} m 로 계산돼 비현실적입니다`, { calib });

  // 2) 킥 순간
  t = now();
  const half = Math.max(3, Math.round(inp.ball.d * 0.45));
  // 손에 든 폰은 조금씩 움직인다 — 멈춘 공이 공 지름만큼 밀려도 따라간다
  const reach = Math.max(6, Math.round(inp.ball.d));
  const box = (f: FrameAccess, r: number): Float32Array => {
    const n = 2 * r + 1;
    const rgba = f.region(Math.round(inp.ball.u) - r, Math.round(inp.ball.v) - r, n, n);
    const g = new Float32Array(n * n);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
    return g;
  };
  let finder: KickFinder | null = null;
  // 어두운 영상(저녁)의 공은 회색으로 찍힌다: 멈춘 공의 밝은 쪽이 낮보다 얼마나 어두운지 (1 = 낮)
  let bright = 1;
  const kickScan = await src.scan(
    inp.tapTime,
    src.duration,
    'fast',
    (f) => {
      if (!finder) {
        const ref = box(f, half);
        bright = brightness(ref);
        finder = new KickFinder(ref, half, reach);
      } else {
        finder.push(f.t, box(f, half + reach));
        // 공 자리가 1.5초 넘게 계속 비어 있으면 더 볼 필요 없다
        if (finder.goneFor() > 1.5) return false;
      }
    },
    (p) => inp.onProgress?.('차는 순간 찾는 중', p),
  );
  timings.kick = now() - t;
  const tStart = (finder as KickFinder | null)?.result() ?? null;
  if (tStart === null && kickScan.frames < 5)
    return fail(`이 폰에서 영상을 재생하며 읽지 못했어요 (${kickScan.frames}장). 앱을 껐다 켜고 다시 해 보거나, 사파리에서 열어 주세요.`, { calib });
  if (tStart === null) return fail('공이 차이는 장면을 찾지 못했습니다. 공을 찍은 장면이 킥 전인지 확인해 주세요.', { calib });

  // 3) 추적: 관심 영역 = 멈춘 공 ~ 골대, 위로 골대 높이만큼 더
  //    골대 일부만 보였으면 계산한 카메라로 네 모서리를 그려 쓴다 (화면 밖이면 관심 영역은 화면 끝에서 잘린다)
  t = now();
  const goalImg: [number, number][] = partial ? goalObject(inp.goalKind).map((P) => calib.cam.proj(P)) : (inp.goal as [number, number][]);
  const gx = goalImg.map((p) => p[0]);
  const gy = goalImg.map((p) => p[1]);
  const gh = Math.max(...gy) - Math.min(...gy);
  const gw = Math.max(...gx) - Math.min(...gx);
  const margin = 3 * inp.ball.d;
  let rx0 = Math.min(inp.ball.u, ...gx) - Math.max(margin, 0.6 * gw);
  let rx1 = Math.max(inp.ball.u, ...gx) + Math.max(margin, 0.6 * gw);
  let ry0 = Math.min(...gy) - 1.5 * gh;
  let ry1 = inp.ball.v + margin;
  if (noGoal) {
    // 골대 자리를 모르니 공보다 위쪽 화면 전체를 본다
    rx0 = 0;
    rx1 = W;
    ry0 = 0;
  }
  rx0 = Math.max(0, Math.floor(rx0));
  ry0 = Math.max(0, Math.floor(ry0));
  rx1 = Math.min(W, Math.ceil(rx1));
  ry1 = Math.min(H, Math.ceil(ry1));
  const rw = rx1 - rx0;
  const rh = ry1 - ry0;
  const goalCenter: [number, number] = [gx.reduce((a, b) => a + b, 0) / 4, gy.reduce((a, b) => a + b, 0) / 4];
  const ts = THUMB_W / W;
  const exclude: [number, number, number, number] = [rx0 * ts, ry0 * ts, rx1 * ts, ry1 * ts];
  // 기준 장면(탭한 장면)의 저해상도 — 흔들림 기준
  let refThumb: GrayImage | null = null;
  await src.scan(inp.tapTime, inp.tapTime, 'full', (f) => {
    if (!refThumb) refThumb = f.thumb();
  });
  // 잡은 공이 멈춘 자리 → 골대 가운데 거리의 85% 넘게 갔는지 (화면에서)
  const reachesGoal = (pts: { u: number; v: number }[]): boolean => {
    if (!pts.length) return false;
    const dx = goalCenter[0] - inp.ball.u;
    const dy = goalCenter[1] - inp.ball.v;
    const L = Math.hypot(dx, dy) || 1;
    const q = pts[pts.length - 1];
    return ((q.u - inp.ball.u) * dx + (q.v - inp.ball.v) * dy) / (L * L) > 0.85;
  };
  // 공 색: 멈춘 공 안쪽 (테두리의 잔디는 빼고)
  let chroma = 90;
  await src.scan(inp.tapTime, inp.tapTime, 'full', (f) => {
    const n = Math.max(3, Math.round(0.6 * inp.ball.d));
    chroma = maxChroma(f.region(Math.round(inp.ball.u - n / 2), Math.round(inp.ball.v - n / 2), n, n), 120 * bright);
  });
  // 지금까지 잡은 점들로 공이 보일 자리와 크기 (가려진 공을 기다릴 때)
  let seen: { n: number; fit: FitResult } | null = null;
  const foresee = (pts: TrackPoint[], t: number) => {
    if (seen?.n !== pts.length) {
      // 점이 몇 개 없을 땐 일부 가린 점 하나에도 크게 흔들린다 — 윤곽 중심과 밝은 점 중심 가운데 더 매끄러운 쪽을 쓴다
      const round = pts.filter((p) => p.center).map(centerOf);
      const fits = [round, ...(pts.length < 20 ? [pts] : [])].filter((o) => o.length >= 5).map((o) => fitFlight(calib.cam, P0, o, { tolPx: 3 * s }));
      if (!fits.length) return null;
      seen = { n: pts.length, fit: fits.reduce((a, b) => (b.rmsPx < a.rmsPx ? b : a)) };
    }
    const P = positionAt(seen.fit, t);
    if (!(calib.cam.depth(P) > 0.5)) return null;
    const [u, v] = calib.cam.proj(P);
    return { u, v, d: (calib.cam.f * inp.ballM) / calib.cam.depth(P) };
  };
  // 벽(더미)이 공에 맞아 움직이는지 — 처음 따라갈 때 읽는 그림으로 함께 본다
  let watch: WallWatch | null = null;
  const runTrack = async (quality: 'full' | 'slow' | 'exact', avoid: TrackPoint[] = [], hidden = false, nearM?: number) => {
    // 킥 순간 추정은 몇 프레임 늦을 수 있어 조금 앞에서부터 찾는다
    const tracker = new BallTracker({
      rest: inp.ball,
      goalCenter,
      goalCorners: goalImg,
      tStart: tStart - 0.08,
      scale: s,
      // 폰 바로 앞 공은 차이자마자 화면에서 작아지고 느려진다 — 깊이를 알려 줘 추적 조건을 맞춘다
      restDepthM: calib.cam.depth(P0),
      bright,
      chroma,
      avoid,
      nearM,
      foresee: hidden ? foresee : undefined,
    });
    let shift: [number, number] = [0, 0];
    let maxMotion = 0;
    const eye = watch ? null : new WallWatch(rx0, ry0, rw, rh);
    watch ??= eye;
    const stats = await src.scan(
      Math.max(inp.tapTime, tStart - 0.25),
      Math.min(src.duration, tStart + 3.2),
      quality,
      (f) => {
        if (tracker.mode === 'done') return false;
        if (refThumb) {
          shift = estimateShiftSub(refThumb, f.thumb(), [shift[0], shift[1]], exclude);
          maxMotion = Math.max(maxMotion, Math.hypot(shift[0], shift[1]) / ts);
        }
        const sx = Math.round(shift[0] / ts);
        const sy = Math.round(shift[1] / ts);
        const data = f.region(rx0 + sx, ry0 + sy, rw, rh);
        eye?.push(f.t, data);
        tracker.push({ t: f.t, data, width: rw, height: rh, ox: rx0, oy: ry0 });
      },
      (p) => inp.onProgress?.(quality === 'full' ? '공 따라가는 중' : '공 따라가는 중 (천천히 다시)', p),
    );
    return { tracker, maxMotion, stats };
  };
  let run = await runTrack('full');
  // 기기가 느려 프레임을 많이 건너뛰었으면 더 천천히 한 번 더
  if (run.stats.dropped > 0.1) run = await runTrack('slow');
  // 골대에 닿기 전에 공을 놓쳤으면(일부 폰은 재생하며 읽은 그림이 시각보다 늦다) 한 장씩 탐색해 다시 따라간다
  if (run.tracker.reason === '공을 놓침' && !reachesGoal(run.tracker.result())) {
    const again = await runTrack('exact');
    if (again.tracker.result().length > run.tracker.result().length) run = again;
  }
  timings.track = now() - t;

  // 4) 궤적
  t = now();
  inp.onProgress?.('궤적 계산 중', 0);
  // 공 중심 오차는 해상도를 낮춰도 1~2px 아래로 줄지 않는다 — 저해상도에선 허용치를 바닥값에서 멈춘다
  const sNoise = Math.max(s, LOW_RES_FLOOR);
  const smooth = noGoal ? NO_GOAL_ROUGH : ROUGH;
  let wall: { t: number } | null = null;
  /** 벽에 맞기 전의 점만 */
  const clean = (pts: TrackPoint[]) => (wall ? pts.filter((p) => p.t < wall!.t - 1e-3) : pts);
  const flight = (tr: BallTracker) => {
    let track = clean(tr.result());
    // 골대가 없으면 폰 기울기도 궤적과 함께 맞춘다 — 그때의 카메라와, 기울기를 모르는 만큼의 속도 범위
    let cam = calib.cam;
    let tilt: [number, number] | null = null;
    const solve = () => {
      if (track.length < MIN_TRACK) return null;
      const obs = track.map((p) => ({ t: p.t, u: p.u, v: p.v }));
      if (!noGoal) return fitFlight(cam, P0, obs, { tolPx: 3 * sNoise });
      const g = fitNoGoal(noGoal, calib.cam.f, obs, sNoise, 3 * sNoise);
      if (!g) return null;
      cam = g.cam;
      tilt = g.range;
      return g.fit;
    };
    let fit = solve();
    // 골라인을 지난 뒤는 골망에 닿아 느려진다. 빠른 공은 그 뒤 몇 점만 섞여도 앞쪽 속도까지 틀어진다.
    // 잡힌 공 크기가 그 거리에서 보일 크기와 다른 점은 차는 사람 팔·크로스바와 붙었거나 일부 가린 것이라 중심도 밀려 있다
    for (let k = 0; k < 2 && fit; k++) {
      const end = noGoal ? Infinity : (fit.goalCross?.t ?? Infinity);
      const good = rightSize(cam, fit, track, inp.ballM).filter((p) => p.t <= end);
      if (good.length === track.length || good.length < MIN_TRACK) break;
      track = good;
      fit = solve();
    }
    const why: string[] = [];
    if (fit) {
      if (fit.rmsPx > smooth * sNoise) why.push(`궤적이 매끄럽지 않습니다 (오차 ${fit.rmsPx.toFixed(1)}px). 공이 차는 사람에게 가렸다면 옆으로 조금 더 비켜서 찍어 주세요`);
      if (!(fit.speedKmh > 20 && fit.speedKmh < 160)) why.push(`속도 ${fit.speedKmh.toFixed(0)} km/h 는 비현실적입니다`);
      if (noGoal && offSize(cam, fit, track, inp.ballM) > NO_GOAL_SIZE) why.push('날아가는 공 크기가 계산한 거리와 맞지 않습니다. 공 원을 공에 딱 맞추거나, 골대가 보이게 찍어 주세요');
      if (fit.tKick < tStart - EARLY_MAX) why.push('공이 아닌 것을 따라간 것 같습니다 (공이 떠나기 전부터 날아가고 있음)');
    }
    return { track, fit, why, cam, tilt };
  };
  // 비행으로 볼 수 있는 가장 믿을 만한 토막: 공이 가렸다 나오거나 골망에 걸리면 전체로는 한 비행이 아니지만, 앞쪽 일부는 깨끗하다.
  // 따라가 본 것들 전부에서 앞토막을 잘라 맞춰 보고, 속도가 가장 좁게 정해지는 것을 고른다
  const tries: typeof run[] = [];
  const bestPart = () => {
    const found: { run: typeof run; track: TrackPoint[]; fit: FitResult; sd: number }[] = [];
    for (const r of tries) {
      const pts = clean(r.tracker.pts);
      const round = pts.filter((p) => p.center).map(centerOf);
      for (const all of [pts, round])
        for (let n = all.length; n >= ROUGH_TRACK; n = Math.min(n - 1, Math.floor(n * 0.85))) {
          const track = all.slice(0, n);
          const fit = fitFlight(calib.cam, P0, track.map((p) => ({ t: p.t, u: p.u, v: p.v })), { tolPx: 3 * sNoise });
          if (fit.rmsPx > smooth * sNoise || !(fit.speedKmh > 20 && fit.speedKmh < 160) || fit.tKick < tStart - EARLY_MAX || fit.elevDeg > 60) continue;
          // 차는 발·다리를 따라간 토막: 그 거리의 공 크기와 다르다
          const size = track.map((p) => ((p.center ? 2 * p.center[2] : p.dia) * calib.cam.depth(positionAt(fit, p.t))) / (calib.cam.f * inp.ballM)).sort((a, b) => a - b)[n >> 1];
          if (size < 0.65 || size > 1.5) continue;
          if (noGoal && offSize(calib.cam, fit, track, inp.ballM) > NO_GOAL_SIZE) continue;
          found.push({ run: r, track, fit, sd: speedSpread(calib.cam, fit, Math.max(sNoise, fit.rmsPx)) / fit.speedKmh });
        }
    }
    const best = found.sort((a, b) => a.sd - b.sd)[0];
    if (!best) return null;
    // 비슷하게 믿을 만한 다른 토막들이 말하는 속도와 더 많이 다르면 그만큼 넓게 본다
    const near = found.filter((f) => f.sd < 1.5 * best.sd);
    const off = Math.sqrt(near.reduce((s, f) => s + (f.fit.speedKmh / best.fit.speedKmh - 1) ** 2, 0) / near.length);
    return { ...best, sd: Math.max(best.sd, off) };
  };
  tries.push(run);
  // 벽에 맞았으면 맞기 전까지만 쓴다. 골대 가까이에서 바뀐 것은 벽이 아니라 골망이 출렁인 것이다
  const look = () => {
    wall = (watch as WallWatch | null)?.hit(run.tracker.pts) ?? null;
    const f = flight(run.tracker);
    if (!wall || noGoal || !f.fit || positionAt(f.fit, wall.t)[1] <= WALL_MIN * P0[1]) return f;
    wall = null;
    return flight(run.tracker);
  };
  let fl = look();
  const firstTry = { run, fl };
  const wrong = () => fl.why.length > 0 || !fl.fit || (run.tracker.reason === '공을 놓침' && tooShort(fl.fit));
  // 골라인에 한참 못 미쳐 끊겼으면 차는 사람에게 가린 것일 수 있다 — 다시 나올 때까지 기다리며 따라가 보고, 더 길고 매끄러우면 그쪽을 쓴다
  const cut = fl.fit?.goalCross ? fl.fit.goalCross.t - fl.track[fl.track.length - 1].t > CUT_MIN : false;
  if (wrong() || cut) {
    const again = await runTrack('full', [], true);
    tries.push(again);
    const f2 = flight(again.tracker);
    const better = f2.fit && !f2.why.length && !tooShort(f2.fit) && (wrong() || (f2.fit.tSpan > fl.fit!.tSpan && f2.fit.rmsPx <= Math.max(sNoise, fl.fit!.rmsPx)));
    if (better) {
      run = again;
      fl = f2;
    }
  }
  // 렌즈 화각을 짐작으로 쓰므로 폰 바로 앞 공이 조금 멀리 있는 것으로 계산될 수 있다 — 바로 앞 공으로 보고도 따라가 본다
  const z0 = calib.cam.depth(P0);
  if (!wall && wrong() && z0 >= NEAR_M && z0 < NEAR_ALSO) {
    const before = { run, fl };
    run = await runTrack('full', [], false, NEAR_ALSO);
    tries.push(run);
    fl = look();
    if (wrong() && !wall) ({ run, fl } = before);
  }
  // 그래도 공의 비행으로 볼 수 없으면, 공이 아니라 공 옆을 지나는 차는 사람의 양말·신발·손을 따라간 것이다
  // (공 뒤에서 찍으면 다리가 공 앞을 지난다). 그 자취를 빼고 다시 찾는다
  const avoid: TrackPoint[] = [];
  for (let k = 0; k < 3 && !wall && wrong() && run.tracker.pts.length; k++) {
    avoid.push(...run.tracker.pts);
    run = await runTrack('full', avoid);
    tries.push(run);
    fl = look();
  }
  if (wrong() && !wall) ({ run, fl } = firstTry);
  // 끝까지 온전한 비행을 못 얻었으면 깨끗한 토막으로 대략이라도 계산한다
  let part: ReturnType<typeof bestPart> = null;
  if (wrong() || !fl.fit || tooShort(fl.fit)) {
    part = bestPart();
    if (part) {
      run = part.run;
      fl = { track: part.track, fit: part.fit, why: [], cam: calib.cam, tilt: null };
    }
  }
  // 온전한 비행이라도 속도가 넓게만 정해졌으면 다른 토막과 견준다. 처음 맞춘 궤적이 틀리면 거기에 크기가 안 맞는다고
  // 멀쩡한 뒤쪽 점을 버려(rightSize) 틀린 채로 굳을 수 있다 — 더 많은 점으로 속도가 뚜렷이 좁게 정해지는 토막이 있으면 그쪽을 쓴다
  else if (!noGoal) {
    const own = speedSpread(fl.cam, fl.fit, Math.max(sNoise, fl.fit.rmsPx)) / fl.fit.speedKmh;
    if (SPREAD * own > ROUGH_MIN) {
      const p = bestPart();
      if (p && p.track.length > fl.track.length && p.sd < SURER * own) {
        part = p;
        run = p.run;
        fl = { track: p.track, fit: p.fit, why: [], cam: calib.cam, tilt: null };
      }
    }
  }
  const { tracker } = run;
  // 흔들림을 없앤 영상이면 화면은 가만히 있다 — 원래 얼마나 움직였는지는 따로 알려 준다
  const motion = steady?.motion(tStart - 0.25, tStart + 3.2);
  const maxMotion = motion ? motion.px : run.maxMotion;
  timings.droppedPct = Math.round(run.stats.dropped * 100);
  const { track, fit } = fl;
  const debug = { tStart, raw: tracker.pts, stop: tracker.reason };
  const struck = wall as { t: number } | null;
  const hitWall = struck && { t: struck.t, seen: clean(tracker.pts).length };
  if (hitWall && (!fit || fl.why.length)) {
    reasons.length = 0;
    return fail(`공이 벽에 맞아 잴 수 없어요. 맞기 전에 공을 찾은 장면이 ${hitWall.seen}장뿐이에요. 벽을 넘긴 킥으로 재 주세요`, { calib, track, cameraMotionPx: maxMotion, distanceM, debug, wall: hitWall });
  }
  if (!fit) {
    return fail(`공을 충분히 따라가지 못했습니다 (${track.length}점${tracker.reason ? `, ${tracker.reason}` : ''}). 삼각대로 고정하고 공이 가려지지 않게 찍어 주세요.`, {
      calib,
      track,
      cameraMotionPx: maxMotion,
      distanceM,
      debug,
    });
  }
  // 5) 범위 — 초점거리 끝의 카메라에서는 공 위치도 다시 잡는다
  const atEnd = (cam: Cam) => refitSpeed(cam, cam.ground(inp.ball.u, inp.ball.v, inp.ballM / 2), fit.used, fit.params);
  let lo: number;
  let hi: number;
  if (noGoal) {
    // 화각 · 폰 기울기 · 공 크기 세 가지가 따로 틀릴 수 있다 → 각각의 폭을 제곱해서 더한다
    const h = fl.cam.C[2];
    const v = fit.speedKmh;
    const ends = (a: (number | null)[]): [number, number] => {
      const k = [v, ...a.filter((x): x is number => x !== null)];
      return [1 - Math.min(...k) / v, Math.max(...k) / v - 1];
    };
    const size = Math.max(BALL_SIZE_ERR, sNoise / inp.ball.d);
    const parts = [
      ends(calib.fRange.map((f) => speedWith(noGoal, f, h, fit))),
      ends(fl.tilt ?? [0.7, 2.1].map((x) => speedWith(noGoal, calib.cam.f, x, fit))),
      ends([1 - size, 1 + size].map((k) => speedWith(noGoal, calib.cam.f, h, fit, k))),
    ];
    lo = v * (1 - Math.min(0.9, Math.hypot(...parts.map((p) => p[0]))));
    hi = v * (1 + Math.hypot(...parts.map((p) => p[1])));
  } else {
    lo = atEnd(calib.camLo);
    hi = atEnd(calib.camHi);
  }
  timings.fit = now() - t;
  const speed = fit.speedKmh;
  // 화각(초점거리) 범위에서 오는 폭 + 추적·모델에서 오는 최소 ±3%
  // 점이 적을수록 커지는 추적 오차를 더한다 (서로 상관없는 두 오차라 제곱해서 더한다)
  const sd = part?.sd ?? speedSpread(fl.cam, fit, Math.max(sNoise, fit.rmsPx)) / speed;
  const wide = (r: number) => Math.hypot(r, SPREAD * sd);
  const range: [number, number] = [speed * (1 - Math.min(0.9, wide(1 - Math.min(0.97, lo / speed, hi / speed)))), speed * (1 + wide(Math.max(1.03, lo / speed, hi / speed) - 1))];

  // 판정
  reasons.push(...fl.why);
  const isRough = (part && tooShort(fit)) || SPREAD * sd > ROUGH_MIN || range[1] / range[0] > 1.6;
  if ((!part && tooShort(fit)) || (range[1] / range[0] > RANGE_MAX && (!partial || noGoal))) reasons.push(`날아가는 구간이 짧습니다 (${fit.nUsed}점, ${fit.tSpan.toFixed(2)}초)`);
  if (motion ? motion.lost > LOST_MAX : maxMotion > 40 * s) reasons.push('카메라가 많이 움직였습니다 — 삼각대나 고정된 곳에서 찍으면 정확해집니다');
  // 골대 일부만으로는 카메라 위치가 공 크기 하나에 기대어 범위가 넓어진다. 너무 넓으면 숫자를 내지 않는다
  if (partial && !noGoal && range[1] / range[0] > RANGE_MAX) reasons.push('골대 일부만 보여서 거리를 정할 수 없습니다 — 골대가 더 많이 보이게 찍어 주세요');
  const hard = reasons.length > 0;
  // 이 구도에선 골대·공만으로 초점거리가 정해지지 않아 폰 화각 사전값이 결과를 좌우한다.
  // 그래서 기기 화각이 레퍼런스로 확인된 경우(focalPrior σ ≤ 0.03)에만 '측정', 나머지는 '추정'.
  const knownLens = !!inp.focalPrior && inp.focalPrior.sigma <= 0.03;
  const tight = (range[1] - range[0]) / 2 / speed <= 0.05;
  let grade: Grade = 'failed';
  if (!hard) grade = !partial && knownLens && tight && fit.nUsed >= 18 && fit.rmsPx <= 2 * s ? 'measured' : 'estimated';
  if (!hard && isRough) {
    grade = 'rough';
    reasons.unshift(partial && !noGoal && SPREAD * sd <= ROUGH_MIN ? '골대가 조금만 보여서 대략 계산했어요' : '공이 잠깐만 보여서 대략 계산했어요. 공이 차는 사람에게 가리지 않게 옆으로 조금 비켜서 찍으면 정확해져요');
  }
  if (!hard && hitWall) reasons.push('공이 벽에 맞아서 맞기 전까지만 계산했어요');
  if (!hard && noGoal) reasons.push('골대 없이 공 크기로 계산했어요. 골대가 다 보이면 골라인 높이와 거리도 나와요');
  if (!hard && partial && !noGoal && !isRough) reasons.push('골대 일부만 보여 범위가 넓습니다 — 골대 전체가 보이면 더 정확해집니다');
  if (!hard && !noGoal && fit.goalCross && track[track.length - 1].t < fit.goalCross.t - 0.12)
    reasons.push('공을 골대 앞까지만 따라가서 골라인 높이는 앞 구간으로 내다본 값이에요');

  // 6) 다른 방법: 공이 골망·골대에 닿은 순간까지 써서 (골대를 모르면 할 수 없다). 등급은 위에서 정한 그대로
  const hit = hard || noGoal || hitWall ? null : fitArrival(fl.cam, fit, tracker.pts, inp.goalKind, inp.ballM, sNoise, range, inp.hit ?? null);
  const asSpeed = (f: FitResult): MethodSpeed => ({ kmh: f.speedKmh, lo: (range[0] / speed) * f.speedKmh, hi: (range[1] / speed) * f.speedKmh, elevDeg: f.elevDeg });
  const byHit = !!hit && (inp.method ?? SPEED_METHOD) === 'arrival';
  const out = byHit ? hit.fit : fit;
  const main = asSpeed(out);
  const methods: Methods = {
    used: byHit ? 'arrival' : 'flight',
    flight: asSpeed(fit),
    arrival: hit && asSpeed(hit.fit),
    hit: hit && { t: hit.arrival.t, at: hit.arrival.at, given: !!inp.hit },
  };

  return {
    grade,
    reasons,
    wall: hitWall,
    speedKmh: grade === 'failed' ? null : main.kmh,
    speedRange: grade === 'failed' ? null : [main.lo, main.hi],
    methods: grade === 'failed' ? null : methods,
    elevDeg: out.elevDeg,
    distanceM,
    noGoal: !!noGoal,
    goalCross: noGoal ? null : out.goalCross,
    crossSeen: !noGoal && !!out.goalCross && track.length > 0 && track[track.length - 1].t >= out.goalCross.t - 0.12,
    tKick: out.tKick,
    track: track.slice(0, fit.nUsed),
    fit: out,
    calib: fl.cam === calib.cam ? calib : { ...calib, cam: fl.cam },
    cameraMotionPx: maxMotion,
    timings,
    debug,
  };
}
