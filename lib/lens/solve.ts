/**
 * 여러 방향에서 찍은 A4 종이의 네 모서리로 폰의 화각(초점거리 / 영상 긴 변)을 잰다.
 * A4 의 가로:세로를 알고 있으니, 기울여 본 종이가 어떻게 찌그러졌는지가 초점거리를 정한다.
 * 정면에서 본 장면은 정보가 없고, 비스듬할수록 정보가 많다 → 여러 장면을 한꺼번에 맞춘다.
 */
import { homography, rodrigues, rotToVec, type Mat3, type Vec3 } from '../rearview/camera';
import { leastSquares } from '../rearview/lm';
import type { Px } from './paper';

export const A4: [number, number] = [0.297, 0.21]; // m

export interface LensFit {
  /** 초점거리 / 영상 긴 변 */
  ratio: number;
  /** 1σ (같은 단위) */
  sigma: number;
  /** 쓴 장면 수 */
  used: number;
  /** 모서리가 맞는 정도 (px, 긴 변 1920 기준) */
  rmsPx: number;
}

const LO = 0.3;
const HI = 2.2;

function rect(turned: boolean): Px[] {
  const [a, b] = turned ? [A4[1], A4[0]] : A4;
  return [
    [0, 0],
    [a, 0],
    [a, b],
    [0, b],
  ];
}

/** f 하나에서 종이 자세를 맞추고 남는 모서리 오차 (px) */
function residualsAt(obj: Px[], img: Px[], H: number[], f: number, cx: number, cy: number): number[] | null {
  const col = (j: number): Vec3 => [(H[j] - cx * H[6 + j]) / f, (H[3 + j] - cy * H[6 + j]) / f, H[6 + j]];
  const a = col(0);
  const b = col(1);
  const c = col(2);
  let lam = 2 / (Math.hypot(...a) + Math.hypot(...b));
  if (c[2] * lam < 0) lam = -lam;
  const x: Vec3 = [a[0] * lam, a[1] * lam, a[2] * lam];
  const y: Vec3 = [b[0] * lam, b[1] * lam, b[2] * lam];
  // 두 축을 서로 직각으로 (양쪽에서 똑같이 나눠)
  const p = x.map((v, i) => v + y[i]) as Vec3;
  const m = x.map((v, i) => v - y[i]) as Vec3;
  const np = Math.hypot(...p) * Math.SQRT2;
  const nm = Math.hypot(...m) * Math.SQRT2;
  if (!(np > 1e-9) || !(nm > 1e-9)) return null;
  const e1 = p.map((v, i) => v / np + m[i] / nm) as Vec3;
  const e2 = p.map((v, i) => v / np - m[i] / nm) as Vec3;
  const e3: Vec3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const R: Mat3 = [e1[0], e2[0], e3[0], e1[1], e2[1], e3[1], e1[2], e2[2], e3[2]];
  const fun = (q: number[]) => {
    const M = rodrigues([q[0], q[1], q[2]]);
    const r: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [X, Y] = obj[i];
      const zz = Math.max(1e-3, M[6] * X + M[7] * Y + q[5]);
      r.push(cx + (f * (M[0] * X + M[1] * Y + q[3])) / zz - img[i][0], cy + (f * (M[3] * X + M[4] * Y + q[4])) / zz - img[i][1]);
    }
    return r;
  };
  const s = leastSquares(fun, [...rotToVec(R), c[0] * lam, c[1] * lam, c[2] * lam], { scale: [0.05, 0.05, 0.05, 0.02, 0.02, 0.05], maxIter: 25 });
  return s.fun;
}

export function solveLens(views: Px[][], W: number, H: number): LensFit | null {
  const L = Math.max(W, H);
  const cx = W / 2;
  const cy = H / 2;
  const px = L / 1920;
  const G = 60;
  const ratios = Array.from({ length: G + 1 }, (_, i) => LO * Math.pow(HI / LO, i / G));
  /** 장면마다, 긴 변이 어느 쪽인지 두 경우의 오차 곡선 (제곱합, px² @1920) */
  const curves: number[][][] = [];
  for (const v of views) {
    const both = [false, true].map((turned) => {
      const obj = rect(turned);
      const h = homography(obj, v);
      if (!h) return null;
      return ratios.map((r) => {
        const e = residualsAt(obj, v, h, r * L, cx, cy);
        return e ? e.reduce((s, q) => s + q * q, 0) / (px * px) : 1e6;
      });
    });
    if (both[0] && both[1]) curves.push(both as number[][]);
  }
  if (curves.length < 6) return null;

  // 손떨림 보정이 화면 가운데를 조금씩 옮기고 모서리도 1px 쯤 틀린다 → 그만큼을 정상 오차로 본다
  const S2 = 1.5 ** 2;
  const rho = (c: number) => 2 * (Math.sqrt(1 + c / S2) - 1); // 크게 어긋난 장면은 덜 믿는다
  const total = (idx: number[], k: number) => idx.reduce((s, i) => s + rho(Math.min(curves[i][0][k], curves[i][1][k])), 0);
  const minimum = (idx: number[]): number => {
    let bk = 0;
    const c = ratios.map((_, k) => total(idx, k));
    for (let k = 1; k <= G; k++) if (c[k] < c[bk]) bk = k;
    if (bk === 0 || bk === G) return NaN;
    const q = c[bk - 1] - 2 * c[bk] + c[bk + 1];
    const sub = q > 0 ? (0.5 * (c[bk - 1] - c[bk + 1])) / q : 0;
    return LO * Math.pow(HI / LO, (bk + sub) / G);
  };
  const all = curves.map((_, i) => i);
  const best = minimum(all);
  if (!Number.isFinite(best)) return null;
  const at = Math.round((Math.log(best / LO) / Math.log(HI / LO)) * G);
  const errAt = (i: number) => Math.min(curves[i][0][at], curves[i][1][at]);
  const good = all.filter((i) => errAt(i) <= 8 * 4 ** 2);
  if (good.length < 6 || good.length < 0.6 * all.length) return null;
  const ratio = minimum(good);
  if (!Number.isFinite(ratio)) return null;

  // 1σ: 이웃한 장면은 서로 닮았으므로 8토막으로 나눠 한 토막씩 빼 보며 흔들리는 정도 (jackknife)
  const B = Math.min(8, good.length);
  const est: number[] = [];
  for (let b = 0; b < B; b++) est.push(minimum(good.filter((_, i) => Math.floor((i * B) / good.length) !== b)));
  if (est.some((e) => !Number.isFinite(e))) return null;
  const mean = est.reduce((s, e) => s + e, 0) / B;
  const jack = Math.sqrt(((B - 1) / B) * est.reduce((s, e) => s + (e - mean) ** 2, 0));
  // 가까운 종이에 초점을 맞추면 화각이 1% 안팎 달라지는 것까지 바닥값으로 둔다
  const sigma = Math.hypot(jack, 0.01 * ratio);
  const rmsPx = Math.sqrt(good.reduce((s, i) => s + errAt(i), 0) / (8 * good.length));
  return { ratio, sigma, used: good.length, rmsPx };
}
