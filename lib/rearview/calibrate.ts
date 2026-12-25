/**
 * 카메라 보정 — 사용자가 찍은 골대 모서리 + 멈춘 공 크기 + (선택) 사람 키로
 * 초점거리와 카메라 자세를 구한다.
 *
 * 골대 4점만으로도 자세와 초점거리가 이론상 정해지지만, 뒤 대각선 구도에선 초점거리가 흐릿하다.
 * 그래서 폰 메인 카메라의 화각(초점거리 ≈ 0.74 × 영상 긴 변, 35mm 환산 26mm 안팎)을 약한 사전값으로 넣고,
 * 초점거리를 훑어 비용 곡선에서 '그럴듯한 범위'를 함께 돌려준다 → 속도 범위로 이어진다.
 *
 * 골대가 화면 밖으로 잘리거나 가려져 일부만 보일 때: 보이는 모서리만 점으로 쓰고, 모서리 대신 찍은
 * '기둥·크로스바가 보이는 끝'은 그 3D 선 위에 있다는 조건으로 쓴다. 기준이 적으니 카메라 높이(1.5 m 안팎)와
 * '골라인에서 6 m 넘게 떨어져 찍는다'를 약한 사전값으로 더하고, 시작 자세를 여러 개 놓고 맞춘다.
 */
import { Cam, GOALS, goalObject, poseFromGoal, rodrigues, rotToVec, type GoalKind, type Mat3, type Vec3 } from './camera';
import { leastSquares } from './lm';

export interface HeightObs {
  /** 발(땅 닿는 곳) 화면 좌표 */
  foot: [number, number];
  /** 머리 꼭대기 화면 좌표 */
  head: [number, number];
  heightM: number;
  name: string;
}

/** 골대 선: 왼 기둥, 오른 기둥, 크로스바 */
export type GoalLineKey = 'postL' | 'postR' | 'bar';
/** 골대 선 위의 화면 점들 (모서리가 안 보일 때 '보이는 끝' 등) */
export type GoalLines = Partial<Record<GoalLineKey, [number, number][]>>;

export interface CalibInput {
  width: number;
  height: number;
  /** 왼쪽 아래, 오른쪽 아래, 오른쪽 위, 왼쪽 위. 안 보이는 모서리는 null */
  goal: ([number, number] | null)[];
  /** 골대 일부만 보일 때: 기둥·크로스바 위의 점 */
  goalLines?: GoalLines;
  goalKind: GoalKind;
  /** 멈춘 공: 중심과 지름(px) */
  ball: { u: number; v: number; d: number } | null;
  ballM: number;
  heights: HeightObs[];
  /** 초점거리 사전값 (영상 긴 변 대비). 기본 0.74 (lib/ballspeed 와 같은 값), 표준편차 0.08 */
  focalPrior?: { ratio: number; sigma: number } | null;
}

export interface CalibResult {
  cam: Cam;
  /** 1σ 범위의 초점거리 (사전값 포함 비용 곡선 기준) */
  fRange: [number, number];
  /** 범위 양 끝에서 다시 맞춘 카메라 — 속도 범위 계산용 */
  camLo: Cam;
  camHi: Cam;
  diag: {
    f: number;
    fRatio: number;
    /** 모서리별 어긋남 px (안 보인 모서리는 null) */
    goalPx: (number | null)[];
    /** 골대 일부만 보일 때: 찍은 선 위 점들이 계산한 기둥·크로스바에서 벗어난 정도 (RMS px) */
    goalLinePx: number | null;
    /** 골대 일부만으로 맞췄는지 */
    partialGoal: boolean;
    heights: { name: string; ratio: number; distM: number }[];
    ballRatio: number | null;
    /** 멈춘 공 3D 위치 */
    ballPos: Vec3 | null;
    camPos: Vec3;
    cost: number;
  };
}

/** 골대 선 3D (파이프 중심) */
export function goalLines3d(kind: GoalKind): Record<GoalLineKey, [Vec3, Vec3]> {
  const [BL, BR, TR, TL] = goalObject(kind);
  return { postL: [BL, TL], postR: [BR, TR], bar: [TL, TR] };
}

/** 모서리가 하나라도 빠졌으면 '골대 일부' 보정 */
export function isPartialGoal(goal: ([number, number] | null)[]): boolean {
  return goal.length < 4 || goal.some((p) => !p);
}

/** 화면 점들이 3D 선 AB 를 투영한 직선에서 떨어진 거리 (px, 부호 있음) */
function lineResiduals(cam: Cam, A: Vec3, B: Vec3, pts: [number, number][]): number[] {
  if (cam.depth(A) <= 0.1 || cam.depth(B) <= 0.1) return pts.map(() => 50);
  const a = cam.proj(A);
  const b = cam.proj(B);
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const n = Math.hypot(dx, dy) || 1;
  return pts.map((p) => ((p[0] - a[0]) * -dy + (p[1] - a[1]) * dx) / n);
}

/** 사전값에서 멀어질수록 제곱처럼 비싸지게 (soft_l1 손실이 큰 잔차를 눌러 버리는 것을 막는다) */
const steep = (z: number) => z * (1 + Math.abs(z));

function residualFactory(inp: CalibInput) {
  const obj = goalObject(inp.goalKind);
  const L3 = goalLines3d(inp.goalKind);
  const partial = isPartialGoal(inp.goal);
  const lineEntries = (Object.entries(inp.goalLines ?? {}) as [GoalLineKey, [number, number][]][]).filter(([, p]) => p && p.length);
  const L = Math.max(inp.width, inp.height);
  const s = L / 1920;
  const goalSig = Math.max(2, 4 * s);
  const hSig = Math.max(2, 3 * s);
  const prior = inp.focalPrior === undefined ? { ratio: 0.74, sigma: 0.08 } : inp.focalPrior;
  return (cam: Cam): number[] => {
    const r: number[] = [];
    for (let i = 0; i < 4; i++) {
      const g = inp.goal[i];
      if (!g) continue;
      const p = cam.proj(obj[i]);
      r.push((p[0] - g[0]) / goalSig, (p[1] - g[1]) / goalSig);
    }
    for (const [k, pts] of lineEntries) {
      for (const d of lineResiduals(cam, L3[k][0], L3[k][1], pts)) r.push(d / goalSig);
    }
    for (const h of inp.heights) {
      const P = cam.ground(h.foot[0], h.foot[1]);
      const top = cam.proj([P[0], P[1], h.heightM]);
      r.push((top[1] - h.head[1]) / hSig);
    }
    if (inp.ball) {
      const pred = predictedBallPx(cam, inp.ball.u, inp.ball.v, inp.ballM);
      // 공 가장자리는 음영 때문에 작게 잡히는 경향이 있어 10% 여유
      r.push((pred - inp.ball.d) / Math.max(3 * s, 0.1 * inp.ball.d));
    }
    if (prior) r.push((cam.f / L - prior.ratio) / prior.sigma);
    const C = cam.C;
    // 카메라는 경기장 쪽(y<0), 땅 위(z>0.2)에 있어야 한다
    r.push(C[1] > -1 ? (C[1] + 1) * 50 : 0);
    r.push(C[2] < 0.2 ? (0.2 - C[2]) * 50 : 0);
    if (partial) {
      // 골대 일부만으로는 같은 비용의 엉터리 자세가 많다: 손·삼각대 높이, 골라인에서 6 m 넘게 떨어진 촬영 위치
      r.push(steep((C[2] - 1.5) / 1.5));
      r.push(steep(Math.max(0, C[1] + 6)));
    }
    return r;
  };
}

/**
 * 그 자리의 공이 화면에 보이는 지름 (px).
 * 공은 화면 가운데에서 벗어날수록 바깥으로 늘어난 타원으로 찍힌다: 짧은 지름 f·d/깊이, 긴 지름은 그것의 (거리/깊이)배.
 * 공 맞춤(fitTappedBall)의 지름은 두 지름의 기하평균이라 그것과 견준다. 옆에서 찍어 공이 화면 끝에 있으면 5~10% 차이가 난다.
 */
export function predictedBallPx(cam: Cam, u: number, v: number, ballM: number): number {
  const P = cam.ground(u, v, ballM / 2);
  const C = cam.C;
  const dist = Math.hypot(P[0] - C[0], P[1] - C[1], P[2] - C[2]);
  const z = cam.depth(P);
  if (!(z > 0)) return (cam.f * ballM) / dist;
  return ((cam.f * ballM) / z) * Math.sqrt(dist / z);
}

// ------------------------------------------------------------ 골대 일부만 보일 때의 시작 자세
const mul = (A: Mat3, B: Mat3): Mat3 => {
  const o = new Array(9).fill(0) as Mat3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
  return o;
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/**
 * 보이는 골대 점 쪽을 바라보는 카메라를 여러 방향(골대 정면 기준 ±60°)·거리로 놓은 시작 자세 [rvec, t].
 * 거리는 보이는 골대 점 사이 간격(m)과 화면 간격(px)으로 어림한다.
 */
function lookAtStarts(inp: CalibInput, f: number): number[][] {
  const obj = goalObject(inp.goalKind);
  const P3: Vec3[] = [];
  const uv: [number, number][] = [];
  inp.goal.forEach((g, i) => {
    if (g) {
      P3.push(obj[i]);
      uv.push(g);
    }
  });
  if (!P3.length) return [];
  const A: Vec3 = [0, 1, 2].map((k) => P3.reduce((s, p) => s + p[k], 0) / P3.length) as Vec3;
  const Au = uv.reduce((s, p) => s + p[0], 0) / uv.length;
  const Av = uv.reduce((s, p) => s + p[1], 0) / uv.length;
  let dm = 2.44;
  let dpx = 0.1 * inp.height;
  for (let i = 0; i < P3.length; i++)
    for (let j = i + 1; j < P3.length; j++) {
      const d = Math.hypot(uv[i][0] - uv[j][0], uv[i][1] - uv[j][1]);
      if (d > 5 && (dpx === 0.1 * inp.height || d > dpx)) {
        dpx = d;
        dm = Math.hypot(P3[i][0] - P3[j][0], P3[i][1] - P3[j][1], P3[i][2] - P3[j][2]);
      }
    }
  const D0 = (f * dm) / dpx;
  const d = unit([(Au - inp.width / 2) / f, (Av - inp.height / 2) / f, 1]);
  // 광축(0,0,1)을 d 로 돌리는 최소 회전
  const ax = cross([0, 0, 1], d);
  const sn = Math.hypot(ax[0], ax[1], ax[2]);
  const ang = Math.atan2(sn, d[2]);
  const Q = sn < 1e-9 ? ([1, 0, 0, 0, 1, 0, 0, 0, 1] as Mat3) : rodrigues([(ax[0] / sn) * ang, (ax[1] / sn) * ang, (ax[2] / sn) * ang]);
  const out: number[][] = [];
  for (const k of [0.7, 1.0, 1.5]) {
    for (const deg of [-60, -35, -15, 0, 15, 35, 60]) {
      const ph = (deg * Math.PI) / 180;
      const C: Vec3 = [A[0] + k * D0 * Math.sin(ph), A[1] - k * D0 * Math.cos(ph), 1.5];
      const fwd = unit([A[0] - C[0], A[1] - C[1], A[2] - C[2]]);
      const right = unit(cross(fwd, [0, 0, 1]));
      const down = cross(fwd, right);
      const R = mul(Q, [...right, ...down, ...fwd] as Mat3);
      const t: Vec3 = [
        -(R[0] * C[0] + R[1] * C[1] + R[2] * C[2]),
        -(R[3] * C[0] + R[4] * C[1] + R[5] * C[2]),
        -(R[6] * C[0] + R[7] * C[1] + R[8] * C[2]),
      ];
      out.push([...rotToVec(R), ...t]);
    }
  }
  return out;
}

function fitPoseAtF(inp: CalibInput, res: (c: Cam) => number[], f: number, init: number[] | null, multi = false) {
  const { width: W, height: H } = inp;
  const starts: number[][] = [];
  if (!isPartialGoal(inp.goal)) {
    const p = poseFromGoal(inp.goal as [number, number][], inp.goalKind, f, W, H);
    if (p) starts.push(p);
    // 멀리 작게 보이는 골대는 왼쪽·오른쪽에서 본 두 자세가 모서리 네 개로는 거의 구별되지 않고, 위 해가 틀린 쪽(땅 아래 카메라)
    // 이기도 하다 — 여러 방향에서도 시작해 공 크기·카메라 높이까지 가장 잘 맞는 쪽을 고른다
    if (multi) starts.push(...lookAtStarts(inp, f));
  } else if (multi || !init) {
    starts.push(...lookAtStarts(inp, f));
  }
  if (init) starts.push(init);
  let best: { x: number[]; cost: number } | null = null;
  for (const s0 of starts) {
    const r = leastSquares((q) => res(Cam.fromParams([f, ...q], W, H)), s0, {
      scale: [0.05, 0.05, 0.05, 1, 1, 1],
      loss: 'soft_l1',
      fScale: 3,
      maxIter: 60,
    });
    // 골대 일부만 보일 때는 골라인에 바짝 붙은 엉터리 해를 버린다
    if (isPartialGoal(inp.goal) && Cam.fromParams([f, ...r.x], W, H).C[1] > -4) continue;
    if (!best || r.cost < best.cost) best = { x: r.x, cost: r.cost };
  }
  return best;
}

/**
 * 쓸 수 있는 골대 정보인지: 모서리 4개, 또는 기둥 하나가 땅부터 꼭대기까지(골대 높이) 보이고
 * 크로스바 방향을 알 수 있을 때(다른 모서리 하나 더, 또는 크로스바 위의 점).
 * 크로스바 양 끝만 보이고 기둥 아래가 다 가려진 경우는 경기장 선 없이는 거리가 30% 넘게 틀려 받지 않는다.
 */
export function goalInfoOk(goal: ([number, number] | null)[], lines?: GoalLines): boolean {
  const corners = goal.filter(Boolean).length;
  if (corners === 4) return true;
  const fullPost = (!!goal[0] && !!goal[3]) || (!!goal[1] && !!goal[2]);
  return fullPost && (corners >= 3 || (lines?.bar?.length ?? 0) > 0);
}

export function calibrate(inp: CalibInput): CalibResult | null {
  const { width: W, height: H } = inp;
  const L = Math.max(W, H);
  if (!goalInfoOk(inp.goal, inp.goalLines)) return null;
  const partial = isPartialGoal(inp.goal);
  const res = residualFactory(inp);

  // 1) 초점거리 훑기 (0.45L ~ 1.6L). 몇 칸마다 여러 시작 자세를 새로 놓는다
  const grid: number[] = [];
  for (let k = 0; k <= 26; k++) grid.push(L * 0.45 * Math.pow(1.6 / 0.45, k / 26));
  const prof: { f: number; cost: number; x: number[] }[] = [];
  let prev: number[] | null = null;
  grid.forEach((f, k) => {
    const b = fitPoseAtF(inp, res, f, prev, k % (partial ? 4 : 9) === 0);
    if (!b) return;
    prof.push({ f, cost: b.cost, x: b.x });
    prev = b.x;
  });
  if (!prof.length) return null;
  let bi = 0;
  for (let i = 1; i < prof.length; i++) if (prof[i].cost < prof[bi].cost) bi = i;

  // 2) f 까지 풀어 마무리
  const full = leastSquares((q) => res(Cam.fromParams(q, W, H)), [prof[bi].f, ...prof[bi].x], {
    lo: [0.3 * L, -Infinity, -Infinity, -Infinity, -Infinity, -Infinity, -Infinity],
    hi: [3 * L, Infinity, Infinity, Infinity, Infinity, Infinity, Infinity],
    scale: [0.02 * L, 0.05, 0.05, 0.05, 1, 1, 1],
    loss: 'soft_l1',
    fScale: 3,
    maxIter: 100,
  });
  const cam = Cam.fromParams(full.x, W, H);
  const C = cam.C;
  if (!(C[1] < 0) || !(C[2] > 0.1)) return null;

  // 3) 1σ 범위: 비용이 최소 + 0.5 가 되는 f (훑기 곡선을 다시 맞춘 자세로 정밀화)
  const c0 = full.cost;
  const at = (f: number) => fitPoseAtF(inp, res, f, full.x.slice(1));
  const edge = (dir: 1 | -1): { f: number; x: number[] } => {
    let lo = full.x[0];
    let loX = full.x.slice(1);
    const step = 0.03;
    // 밖으로 나가며 문턱을 넘는 곳을 찾고, 이분법으로 좁힌다
    for (let k = 0; k < 20; k++) {
      const f = lo * (1 + dir * step);
      const b = at(f);
      if (!b) break;
      if (b.cost - c0 > 0.5) {
        let a = lo;
        let bnd = f;
        let bestX = loX;
        for (let j = 0; j < 6; j++) {
          const m = 0.5 * (a + bnd);
          const bm = at(m);
          if (!bm) break;
          if (bm.cost - c0 > 0.5) bnd = m;
          else {
            a = m;
            bestX = bm.x;
          }
        }
        return { f: a, x: bestX };
      }
      lo = f;
      loX = b.x;
      if (Math.abs(lo / full.x[0] - 1) > 0.5) break;
    }
    return { f: lo, x: loX };
  };
  const eLo = edge(-1);
  const eHi = edge(1);
  let camLo = Cam.fromParams([eLo.f, ...eLo.x], W, H);
  let camHi = Cam.fromParams([eHi.f, ...eHi.x], W, H);

  // 골대 일부만 보이면 초점거리 말고도 카메라 위치(골대를 도는 방향)가 공 크기 하나에 기대어 흐릿하다.
  // 공 크기를 -20%·+25% 바꿔 다시 맞춘 카메라까지 넣어, 공 → 골라인 거리가 가장 짧고 긴 둘을 범위 양 끝으로 쓴다.
  if (partial && inp.ball) {
    const ball = inp.ball;
    const cands: Cam[] = [cam, camLo, camHi];
    for (const k of [0.8, 1.25]) {
      const resK = residualFactory({ ...inp, ball: { ...ball, d: ball.d * k } });
      const r = leastSquares((q) => resK(Cam.fromParams(q, W, H)), full.x, {
        lo: [0.3 * L, -Infinity, -Infinity, -Infinity, -Infinity, -Infinity, -Infinity],
        hi: [3 * L, Infinity, Infinity, Infinity, Infinity, Infinity, Infinity],
        scale: [0.02 * L, 0.05, 0.05, 0.05, 1, 1, 1],
        loss: 'soft_l1',
        fScale: 3,
        maxIter: 100,
      });
      const c = Cam.fromParams(r.x, W, H);
      if (c.C[1] < -4 && c.C[2] > 0.1) cands.push(c);
    }
    const dist = (c: Cam) => -c.ground(ball.u, ball.v, inp.ballM / 2)[1];
    cands.sort((a, b) => dist(a) - dist(b));
    camLo = cands[0];
    camHi = cands[cands.length - 1];
  }

  // 진단
  const obj = goalObject(inp.goalKind);
  const goalPx = obj.map((P, i) => {
    const g = inp.goal[i];
    if (!g) return null;
    const p = cam.proj(P);
    return Math.round(Math.hypot(p[0] - g[0], p[1] - g[1]) * 10) / 10;
  });
  let goalLinePx: number | null = null;
  const lineEntries = (Object.entries(inp.goalLines ?? {}) as [GoalLineKey, [number, number][]][]).filter(([, p]) => p && p.length);
  if (lineEntries.length) {
    const L3 = goalLines3d(inp.goalKind);
    const all = lineEntries.flatMap(([k, pts]) => lineResiduals(cam, L3[k][0], L3[k][1], pts));
    goalLinePx = Math.round(Math.sqrt(all.reduce((s, v) => s + v * v, 0) / all.length) * 10) / 10;
  }
  const heights = inp.heights.map((h) => {
    const P = cam.ground(h.foot[0], h.foot[1]);
    const top = cam.proj([P[0], P[1], h.heightM]);
    const pred = h.foot[1] - top[1];
    const meas = h.foot[1] - h.head[1];
    return {
      name: h.name,
      ratio: Math.round((meas / pred) * 1000) / 1000,
      distM: Math.round(Math.hypot(P[0] - C[0], P[1] - C[1], P[2] - C[2]) * 10) / 10,
    };
  });
  let ballRatio: number | null = null;
  let ballPos: Vec3 | null = null;
  if (inp.ball) {
    ballRatio = Math.round((inp.ball.d / predictedBallPx(cam, inp.ball.u, inp.ball.v, inp.ballM)) * 1000) / 1000;
    ballPos = cam.ground(inp.ball.u, inp.ball.v, inp.ballM / 2);
  }
  return {
    cam,
    fRange: [eLo.f, eHi.f],
    camLo,
    camHi,
    diag: { f: cam.f, fRatio: cam.f / L, goalPx, goalLinePx, partialGoal: partial, heights, ballRatio, ballPos, camPos: C, cost: c0 },
  };
}

export { GOALS };
