/**
 * 골대 없이 재기 — 골대가 화면에 없거나 너무 조금 보일 때.
 *
 * 공의 실제 크기(지름 22 cm)와 화면 크기로 폰 → 공 거리를 정하고, 폰 기울기는 공이 떨어지는 모양(중력)에서 구한다.
 * 기울기를 정하면 공이 땅에 있으니 폰 높이도 정해진다 → 손·삼각대 높이(1.4 m 안팎)를 약한 사전값으로 더한다.
 * 좌우 기울기는 0, 초점거리는 폰 화각 사전값으로 본다. 골대까지의 거리와 골라인 높이는 알 수 없다.
 *
 * 세계 좌표는 다른 계산과 맞추려고 공을 (0, -20, 공 반지름)에, 공이 날아간 쪽을 +y 로 놓는다.
 */
import { Cam, type Mat3, type Vec3 } from './camera';
import type { CalibResult } from './calibrate';
import { fitFlight, refitSpeed, type FitResult, type Obs } from './physics';

/** 공 앞 가상의 골대까지 거리 (m) — 방향을 정하는 데만 쓴다 */
const AHEAD = 20;
/** 폰 높이 사전값 (m): 평균, 퍼짐 */
const PHONE_H = [1.4, 0.5];
/** 훑어볼 폰 높이 (m) */
const HEIGHTS = [0.3, 0.7, 1.05, 1.4, 1.75, 2.1, 2.5];

export interface NoGoalInput {
  width: number;
  height: number;
  ball: { u: number; v: number; d: number };
  ballM: number;
  /** 화면에서 공이 날아간 쪽 */
  aim: [number, number];
  focalPrior?: { ratio: number; sigma: number } | null;
}

/** 초점거리 f, 폰 높이 h 일 때의 카메라. 그 높이가 되는 기울기가 없으면 null */
export function camFromBall(inp: NoGoalInput, f: number, h: number): Cam | null {
  const { width: W, height: H, ball } = inp;
  const x = (ball.u - W / 2) / f;
  const y = (ball.v - H / 2) / f;
  // 화면에서 잰 지름은 늘어난 타원의 기하평균: f·D/깊이 · √(거리/깊이) (calibrate.ts predictedBallPx 와 같은 식)
  const z = ((f * inp.ballM) / ball.d) * Math.pow(1 + x * x + y * y, 0.25);
  // 공은 폰보다 (h - 반지름)만큼 아래: y·z·cosθ + z·sinθ = 그 값 (θ = 아래로 숙인 각)
  const r = z * Math.hypot(1, y);
  const q = (h - inp.ballM / 2) / r;
  if (Math.abs(q) > 0.9) return null;
  const th = Math.asin(q) - Math.atan(y);
  const c = Math.cos(th);
  const s = Math.sin(th);
  // 카메라 기준 땅 좌표 (오른쪽, 앞, 위)
  const world = (a: number, b: number, d: number): Vec3 => [a, -s * b + c * d, -c * b - s * d];
  const B = world(x * z, y * z, z);
  const a = world((inp.aim[0] - W / 2) / f, (inp.aim[1] - H / 2) / f, 1);
  // 겨눈 쪽 광선 위에서 공과 AHEAD 떨어진 곳
  const n = Math.hypot(a[0], a[1]) || 1;
  const dx = a[0] / n;
  const dy = a[1] / n;
  const m = B[0] * dx + B[1] * dy;
  const k = m + Math.sqrt(Math.max(0, m * m - (B[0] ** 2 + B[1] ** 2) + AHEAD * AHEAD));
  const gx = k * dx - B[0];
  const gy = k * dy - B[1];
  const g = Math.hypot(gx, gy) || 1;
  // 공 → 그곳이 +y 가 되게 돌리고, 공을 (0, -AHEAD) 로
  const cy = gy / g;
  const sy = gx / g;
  const turn = (v: Vec3): Vec3 => [cy * v[0] - sy * v[1], sy * v[0] + cy * v[1], v[2]];
  const b = turn(B);
  const C: Vec3 = [-b[0], -AHEAD - b[1], h];
  const R = [...turn(world(1, 0, 0)), ...turn(world(0, 1, 0)), ...turn(world(0, 0, 1))] as Mat3;
  const t: Vec3 = [
    -(R[0] * C[0] + R[1] * C[1] + R[2] * C[2]),
    -(R[3] * C[0] + R[4] * C[1] + R[5] * C[2]),
    -(R[6] * C[0] + R[7] * C[1] + R[8] * C[2]),
  ];
  return new Cam(f, R, t, W, H);
}

const ballAt = (inp: NoGoalInput): Vec3 => [0, -AHEAD, inp.ballM / 2];

/** 추적에 쓸 첫 카메라 (폰 높이는 사전값) — 골대 보정과 같은 모양으로 돌려준다 */
export function calibrateNoGoal(inp: NoGoalInput): CalibResult | null {
  const L = Math.max(inp.width, inp.height);
  const prior = inp.focalPrior ?? { ratio: 0.74, sigma: 0.08 };
  const f = prior.ratio * L;
  const make = (ff: number) => [PHONE_H[0], 1.05, 0.7, 1.75].map((h) => camFromBall(inp, ff, h)).find(Boolean) ?? null;
  const cam = make(f);
  if (!cam) return null;
  const fRange: [number, number] = [f * (1 - prior.sigma / prior.ratio), f * (1 + prior.sigma / prior.ratio)];
  return {
    cam,
    fRange,
    camLo: make(fRange[0]) ?? cam,
    camHi: make(fRange[1]) ?? cam,
    diag: { f, fRatio: prior.ratio, goalPx: [null, null, null, null], goalLinePx: null, partialGoal: true, heights: [], ballRatio: 1, ballPos: ballAt(inp), camPos: cam.C, cost: 0 },
  };
}

export interface NoGoalFit {
  cam: Cam;
  fit: FitResult;
  /** 폰 높이(기울기)를 정하지 못해 생기는 속도 범위 */
  range: [number, number];
}

/** 궤적이 가장 잘 맞는 폰 높이(기울기)를 골라 맞춘다. sigmaPx = 점 하나의 오차 */
export function fitNoGoal(inp: NoGoalInput, f: number, obs: Obs[], sigmaPx: number, tolPx: number): NoGoalFit | null {
  const tried: { h: number; cam: Cam; fit: FitResult; cost: number }[] = [];
  const at = (h: number) => {
    const cam = camFromBall(inp, f, h);
    if (!cam) return;
    const fit = fitFlight(cam, ballAt(inp), obs, { tolPx });
    // 이웃한 점은 함께 틀리므로 넷을 하나로 본다. 덜 맞춘(일찍 끊은) 점마다 벌점
    const cost = ((fit.rmsPx / sigmaPx) ** 2 * fit.used.length) / 4 + ((h - PHONE_H[0]) / PHONE_H[1]) ** 2 + (obs.length - fit.used.length);
    tried.push({ h, cam, fit, cost });
  };
  HEIGHTS.forEach(at);
  if (!tried.length) return null;
  tried.sort((a, b) => a.cost - b.cost);
  for (const dh of [-0.17, 0.17]) at(tried[0].h + dh);
  tried.sort((a, b) => a.cost - b.cost);
  const best = tried[0];
  // 비용이 1 만큼 나쁜 높이까지는 그럴듯하다. 훑은 칸 사이에 걸치므로 이웃 칸까지 넉넉히 1.5
  const v = tried.filter((q) => q.cost < best.cost + 1.5).map((q) => q.fit.speedKmh);
  return { cam: best.cam, fit: best.fit, range: [Math.min(...v), Math.max(...v)] };
}

/** 같은 관측을 다른 초점거리·높이·공 크기로 다시 맞춘 속도 (범위 계산용). 안 되면 null */
export function speedWith(inp: NoGoalInput, f: number, h: number, fit: FitResult, sizeK = 1): number | null {
  const cam = camFromBall({ ...inp, ball: { ...inp.ball, d: inp.ball.d * sizeK } }, f, h);
  return cam && refitSpeed(cam, ballAt(inp), fit.used, fit.params);
}
