/**
 * 가상 프리킥 영상 (추적기만 검사): 잔디 위 흰 공이 카메라 앞 Z0 m 에서 골대 쪽으로 날아간다.
 * 차는 사람 흰 양말이 왼쪽에서 들어와 공에 닿는다. 원근은 바늘구멍 카메라 그대로 (초점 1420px, 1920×1080).
 * 공이 폰에 가까울수록 차인 직후 화면에서 빠르게 작아지고 느려진다 — 그 경우를 검사하려고 만든 것.
 */
import { BallTracker } from "../../lib/rearview/track";

export interface SimCase {
  id: string;
  /** 카메라 높이 (m) */
  camH: number;
  /** 공 가로 위치 (m, 카메라 기준 왼쪽 −) */
  X0: number;
  /** 카메라 → 공 깊이 (m) */
  Z0: number;
  speed: number;
  elev: number;
  fps: number;
}

export const SIM_CASES: SimCase[] = [30, 60].flatMap((fps) => [
  { id: `sim-near1.5-${fps}`, camH: 0.6, X0: -0.8, Z0: 1.5, speed: 25, elev: 12, fps },
  { id: `sim-near2.5-${fps}`, camH: 0.8, X0: -0.9, Z0: 2.5, speed: 25, elev: 12, fps },
  { id: `sim-normal5-${fps}`, camH: 1.3, X0: -1, Z0: 5, speed: 25, elev: 12, fps },
  { id: `sim-far9-${fps}`, camH: 1.4, X0: -1, Z0: 9, speed: 25, elev: 12, fps },
]);

const W = 1920, H = 1080, F = 1420, CX = W / 2, CY = H / 2;

export function runSim(sc: SimCase) {
  const Y0 = sc.camH - 0.11;
  const goal = [1.5, sc.camH - 1.22, sc.Z0 + 20];
  const dx = goal[0] - sc.X0, dz = goal[2] - sc.Z0, L = Math.hypot(dx, dz);
  const vh = sc.speed * Math.cos((sc.elev * Math.PI) / 180), vy = -sc.speed * Math.sin((sc.elev * Math.PI) / 180);
  const V = [(vh * dx) / L, vy, (vh * dz) / L];
  const tk = 0.6;
  const pos = (t: number) => {
    const e = Math.max(0, t - tk);
    return [sc.X0 + V[0] * e, Y0 + V[1] * e + 4.9 * e * e, sc.Z0 + V[2] * e];
  };
  const proj = (P: number[]): [number, number] => [(F * P[0]) / P[2] + CX, (F * P[1]) / P[2] + CY];
  const [ru, rv] = proj(pos(0));
  const bp = (2 * F * 0.11) / sc.Z0;
  const gc = proj(goal);
  const corners = [[-3.66, 0], [3.66, 0], [3.66, 2.44], [-3.66, 2.44]].map(([x, h]) => proj([goal[0] + x, sc.camH - h, goal[2]]));
  const tr = new BallTracker({ rest: { u: ru, v: rv, d: bp }, goalCenter: gc, goalCorners: corners, tStart: tk - 0.08, scale: 1, restDepthM: sc.Z0 });
  let s = 7;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const base = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const n = rnd() * 30;
    base[i * 4] = 50 + n;
    base[i * 4 + 1] = 110 + n;
    base[i * 4 + 2] = 45 + n * 0.5;
    base[i * 4 + 3] = 255;
  }
  for (let k = 0; k < sc.fps * 3; k++) {
    const t = k / sc.fps;
    const img = new Uint8ClampedArray(base);
    const sx = ru - 2.5 * bp + ((t - tk + 0.4) / 0.4) * 2.2 * bp;
    const sy = rv + 0.1 * bp;
    if (t > tk - 0.4 && t < tk + 0.3) fill(img, sx - 0.3 * bp, sy - 0.15 * bp, sx + 0.3 * bp, sy + 0.2 * bp, 235);
    const P = pos(t);
    const [u, v] = proj(P);
    disc(img, u, v, (F * 0.11) / P[2]);
    tr.push({ t, data: img, width: W, height: H, ox: 0, oy: 0 });
    if (tr.mode === "done") break;
  }
  const res = tr.result();
  let maxErr = 0;
  for (const p of res) {
    const [u, v] = proj(pos(p.t));
    maxErr = Math.max(maxErr, Math.hypot(u - p.u, v - p.v));
  }
  return { points: res.length, maxErr, reason: tr.reason };
}

function fill(img: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number, g: number) {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, y1); y++)
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, x1); x++) {
      const i = (y * W + x) * 4;
      img[i] = img[i + 1] = img[i + 2] = g;
    }
}

function disc(img: Uint8ClampedArray, u: number, v: number, R: number) {
  for (let y = Math.max(0, Math.floor(v - R)); y <= Math.min(H - 1, v + R); y++)
    for (let x = Math.max(0, Math.floor(u - R)); x <= Math.min(W - 1, u + R); x++) {
      if (Math.hypot(x - u, y - v) > R) continue;
      const i = (y * W + x) * 4;
      const q = Math.max(1, R * 0.5);
      const pat = (Math.floor((x - u) / q) + Math.floor((y - v) / q)) & 1 ? 230 : 200;
      img[i] = img[i + 1] = img[i + 2] = pat;
    }
}
