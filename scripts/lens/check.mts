/**
 * 렌즈 재기 검사 — 화각을 아는 가상 A4 장면을 그려 lib/lens 가 얼마나 맞게 재는지 본다.
 *   npx tsx scripts/lens/check.mts [번호 …]
 *   LENS_FRAMES=폴더 를 주면 그린 장면을 폴더/번호.rgba 로 이어 붙여 남긴다 (영상으로 묶어 화면에서 시험할 때)
 * 넣는 것: 흐린 경계, 잡음, 폰 손떨림 보정처럼 장면마다 흔들리는 화면 가운데, 렌즈 휘어짐, 나뭇결 바닥·그림자, 세로 영상.
 */
import { appendFileSync } from "fs";
import { type Mat3 } from "../../lib/rearview/camera";
import { findPaper, type Px } from "../../lib/lens/paper";
import { A4, solveLens } from "../../lib/lens/solve";

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Scene = { W: number; H: number; ratio: number; tilt: [number, number]; sweep: number; dist: number; pp: number; k1: number; floor: number; noise: number };

/** 카메라 자세: 종이 가운데를 tilt(수직에서 벗어난 각)·az(도는 각)에서 본다 */
function pose(tilt: number, az: number, roll: number): Mat3 {
  const z = [-Math.sin(tilt) * Math.cos(az), -Math.sin(tilt) * Math.sin(az), Math.cos(tilt)]; // 보는 방향 (종이면 z=0, 아래가 +z)
  const up = [Math.cos(tilt) * Math.cos(az), Math.cos(tilt) * Math.sin(az), Math.sin(tilt)];
  const y = up.map((v) => v);
  const x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
  const c = Math.cos(roll), s = Math.sin(roll);
  const x2 = x.map((v, i) => v * c + y[i] * s), y2 = y.map((v, i) => -x[i] * s + v * c);
  return [...x2, ...y2, ...z] as Mat3;
}

function draw(sc: Scene, tilt: number, az: number, roll: number, rnd: () => number) {
  const { W, H } = sc, L = Math.max(W, H), f = sc.ratio * L;
  const R = pose(tilt, az, roll);
  const d = sc.dist, C = [A4[0] / 2 - R[6] * d + (rnd() - 0.5) * 0.06, A4[1] / 2 - R[7] * d + (rnd() - 0.5) * 0.06, -R[8] * d];
  const cx = W / 2 + (rnd() - 0.5) * 2 * sc.pp * L, cy = H / 2 + (rnd() - 0.5) * 2 * sc.pp * L;
  const out = new Uint8ClampedArray(W * H * 4);
  const soft = 0.0006; // 경계 흐림 (m)
  for (let v = 0; v < H; v++)
    for (let u = 0; u < W; u++) {
      let x = (u + 0.5 - cx) / f, y = (v + 0.5 - cy) / f;
      const r2 = x * x + y * y;
      x *= 1 - sc.k1 * r2; y *= 1 - sc.k1 * r2;
      const D = [R[0] * x + R[3] * y + R[6], R[1] * x + R[4] * y + R[7], R[2] * x + R[5] * y + R[8]];
      const t = -C[2] / D[2];
      let g: number;
      if (!(t > 0)) g = 150;
      else {
        const X = C[0] + D[0] * t, Y = C[1] + D[1] * t;
        const e = Math.min(X, A4[0] - X, Y, A4[1] - Y);
        const a = Math.max(0, Math.min(1, 0.5 + e / (2 * soft)));
        const wood = sc.floor + 18 * Math.sin(Y * 90 + 3 * Math.sin(X * 7)) + (Math.abs((Y * 8) % 1) < 0.03 ? -30 : 0);
        const shade = 1 - 0.18 * Math.max(0, Math.min(1, (X + Y) * 2));
        g = (a * 226 + (1 - a) * wood) * shade;
      }
      g += (rnd() - 0.5) * 2 * sc.noise;
      const o = (v * W + u) * 4;
      out[o] = g + 6; out[o + 1] = g; out[o + 2] = g - 10; out[o + 3] = 255;
    }
  return out;
}

const rad = Math.PI / 180;
const base: Scene = { W: 1920, H: 1080, ratio: 0.74, tilt: [15, 62], sweep: 150, dist: 0.62, pp: 0.004, k1: 0, floor: 95, noise: 8 };
const cases: [string, Partial<Scene>][] = [
  ["넓은 화각 0.66", { ratio: 0.66 }],
  ["보통 0.74", {}],
  ["좁은 화각 0.84", { ratio: 0.84, dist: 0.7 }],
  ["세로 영상 0.80", { W: 1080, H: 1920, ratio: 0.8, dist: 0.75 }],
  ["보정 흔들림 큼", { ratio: 0.78, pp: 0.012 }],
  ["렌즈 휘어짐 2%", { ratio: 0.74, k1: 0.03 }],
  ["밝은 바닥", { ratio: 0.7, floor: 140 }],
  ["한쪽에서만 찍음", { ratio: 0.84, sweep: 25, tilt: [35, 60] }],
  ["거의 위에서만", { ratio: 0.84, tilt: [0, 4] }],
  ["0.5배 렌즈 0.42", { ratio: 0.42, dist: 0.4 }],
];
let bad = 0;
const only = process.argv.slice(2).map(Number); // 번호를 주면 그 경우만 (나눠 돌릴 때)
for (const [i0, [name, o]] of cases.entries()) {
  if (only.length && !only.includes(i0)) continue;
  const sc = { ...base, ...o }, rnd = rng(7);
  const N = 24, views: Px[][] = [];
  const t0 = Date.now();
  let ms = 0;
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    const tilt = (sc.tilt[0] + (sc.tilt[1] - sc.tilt[0]) * (0.5 - 0.5 * Math.cos(u * 4 * Math.PI))) * rad;
    const im = draw(sc, tilt, (-90 + (u - 0.5) * sc.sweep) * rad, (rnd() - 0.5) * 0.2, rnd);
    if (process.env.LENS_FRAMES) appendFileSync(`${process.env.LENS_FRAMES}/${i0}.rgba`, new Uint8Array(im.buffer));
    const a = Date.now();
    const p = findPaper(im, sc.W, sc.H);
    ms += Date.now() - a;
    if (p) views.push(p.corners);
  }
  const a = Date.now();
  const r = solveLens(views, sc.W, sc.H);
  const err = r ? (r.ratio / sc.ratio - 1) * 100 : NaN;
  const ok = r ? Math.abs(r.ratio - sc.ratio) <= 2.5 * r.sigma : name === "거의 위에서만";
  if (!ok) bad++;
  console.log(`${ok ? "OK " : "NG "} ${name.padEnd(12)} 종이 ${views.length}/${N}  ${r ? `${r.ratio.toFixed(4)} ±${r.sigma.toFixed(4)}  오차 ${err.toFixed(1)}%  쓴 장면 ${r.used}  ${r.rmsPx.toFixed(2)}px` : "못 잼"}  (찾기 ${(ms / N).toFixed(0)}ms/장, 풀기 ${Date.now() - a}ms, 전체 ${Date.now() - t0}ms)`);
}
process.exit(bad ? 1 : 0);
