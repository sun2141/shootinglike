/**
 * 공 찾기·추적 — 순수 함수/클래스 (브라우저·Node 공용).
 *
 * 프레임은 '관심 영역(ROI) 잘라낸 RGBA' 로 들어온다. 모든 프레임의 잘라낸 영역은
 * 기준 장면 좌표에서 같은 자리를 가리키도록(흔들림 보정 반영) 호출하는 쪽이 맞춰 준다.
 * 7장 고리 버퍼만 들고 있어 메모리는 ROI 7장 분량이다.
 */

export interface Crop {
  /** 영상 시각(초) */
  t: number;
  /** RGBA, width*height*4 */
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
  /** 이 잘라낸 영역의 (0,0) 이 기준 좌표에서 어디인지 */
  ox: number;
  oy: number;
}

export interface TrackPoint {
  t: number;
  u: number;
  v: number;
  dia: number;
  /** 공 윤곽으로 다시 잡은 중심과 반지름 (ballCenter). 추적 판단에는 u·v 를 쓰고, 궤적 계산에 넘길 때만 이 값을 쓴다 */
  center?: [number, number, number];
}

// ------------------------------------------------------------ 멈춘 공 원 맞춤
export interface GrayImage {
  data: Uint8Array | Uint8ClampedArray | Float32Array;
  width: number;
  height: number;
}

/** RGBA → 명도 (Float32) */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): GrayImage {
  const g = new Float32Array(width * height);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return { data: g, width, height };
}

function bil(img: GrayImage, x: number, y: number): number {
  const { data, width: w, height: h } = img;
  if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return NaN;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const a = x - x0;
  const b = y - y0;
  const i = y0 * w + x0;
  return (data[i] * (1 - a) + data[i + 1] * a) * (1 - b) + (data[i + w] * (1 - a) + data[i + w + 1] * a) * b;
}

const det3 = (M: number[][]) =>
  M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) -
  M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) +
  M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);

function circleLsq(P: [number, number][]): { cx: number; cy: number; r: number } | null {
  // x²+y² = 2ax + 2by + c
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, n = 0, sxz = 0, syz = 0, sz = 0;
  for (const [x, y] of P) {
    const z = x * x + y * y;
    sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; n++;
    sxz += x * z; syz += y * z; sz += z;
  }
  const A = [
    [2 * sxx, 2 * sxy, sx],
    [2 * sxy, 2 * syy, sy],
    [2 * sx, 2 * sy, n],
  ];
  const b = [sxz, syz, sz];
  const D = det3(A);
  if (Math.abs(D) < 1e-9) return null;
  const col = (k: number) => A.map((row, i) => row.map((v, j) => (j === k ? b[i] : v)));
  const a = det3(col(0)) / D;
  const bb = det3(col(1)) / D;
  const c = det3(col(2)) / D;
  const r2 = c + a * a + bb * bb;
  return r2 > 0 ? { cx: a, cy: bb, r: Math.sqrt(r2) } : null;
}

/**
 * 탭한 곳 근처의 밝은 공 가장자리를 방사 방향 밝기 변화로 찾아 원을 맞춘다.
 * 아래쪽(그림자·잔디 접촉)은 뺀다. 반환: 중심과 지름(px), 맞춤 잔차.
 */
export function fitRestBall(img: GrayImage, cx: number, cy: number, rMin: number, rMax: number) {
  let c: [number, number] = [cx, cy];
  let r = 0.5 * (rMin + rMax);
  // outermost: 공 안쪽 무늬(검은 줄)도 경계처럼 보이므로 첫 회에는 '가장 바깥의 뚜렷한 경계'를 쓴다
  const edges = (lo: number, hi: number, outermost = false): [number, number][] => {
    const pts: [number, number][] = [];
    for (let k = 0; k < 120; k++) {
      const a = (k / 120) * 2 * Math.PI;
      const deg = (a * 180) / Math.PI;
      if (deg > 40 && deg < 140) continue; // 화면 아래쪽 (그림자·잔디 접촉)
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const prof: [number, number][] = [];
      let best = -Infinity;
      let br = -1;
      for (let rr = Math.max(0.5, lo); rr < hi; rr += 0.25) {
        const g = bil(img, c[0] + dx * (rr - 0.5), c[1] + dy * (rr - 0.5)) - bil(img, c[0] + dx * (rr + 0.5), c[1] + dy * (rr + 0.5));
        if (Number.isNaN(g)) break;
        prof.push([rr, g]);
        if (g > best) {
          best = g;
          br = rr;
        }
      }
      if (outermost && best > 4) {
        const thr = 0.5 * best;
        for (let i = prof.length - 2; i > 0; i--) {
          if (prof[i][1] >= thr && prof[i][1] >= prof[i - 1][1] && prof[i][1] >= prof[i + 1][1]) {
            br = prof[i][0];
            break;
          }
        }
      }
      if (br > 0 && best > 4) pts.push([c[0] + dx * br, c[1] + dy * br]);
    }
    return pts;
  };
  for (let it = 0; it < 3; it++) {
    const P = edges(it === 0 ? rMin : 0.8 * r, it === 0 ? rMax : 1.2 * r, it === 0);
    if (P.length < 12) return null;
    const f1 = circleLsq(P);
    if (!f1) return null;
    const e = P.map(([x, y]) => Math.abs(Math.hypot(x - f1.cx, y - f1.cy) - f1.r));
    const thr = [...e].sort((a, b) => a - b)[Math.floor(e.length * 0.7)];
    const f2 = circleLsq(P.filter((_, i) => e[i] <= thr));
    if (!f2) return null;
    c = [f2.cx, f2.cy];
    r = f2.r;
  }
  const P = edges(0.8 * r, 1.2 * r);
  const res = P.map(([x, y]) => Math.abs(Math.hypot(x - c[0], y - c[1]) - r)).sort((a, b) => a - b);
  const med = res.length ? res[Math.floor(res.length / 2)] : 9;
  if (Math.hypot(c[0] - cx, c[1] - cy) > Math.max(6, r * 1.2)) return null;
  return { u: c[0], v: c[1], d: 2 * r, resid: med };
}

/** 바탕색 퍼짐에 더하는 카메라 잡음 (0~255), 바탕과 이만큼(표준편차 배수) 다르면 더 달라도 같게 본다 */
const RIM_NOISE = 10;
const RIM_CAP = 8;

/**
 * 밝기 경계로 맞춘 원은 공의 어두운 무늬가 테두리에 걸리면 안쪽으로 끌려 4~9% 작다 (거리가 멀게, 속도가 빠르게 나온다).
 * 잔디 색과의 차이로 방향마다 '안은 공, 밖은 바탕' 인 경계 후보를 모두 모으고, 가장 많은 방향이 함께 지나는 원을 고른다.
 * 무늬·다리·표시물·그림자의 경계는 한 원 위에 놓이지 않아 빠진다. 뚜렷한 원이 없으면 null.
 * 화면 가운데에서 벗어난 공은 바깥쪽으로 늘어난 타원이라, 폰 기본 화각으로 그만큼 되돌린 뒤 원을 맞춘다 (d = 두 지름의 기하평균).
 */
export function outerRim(
  region: (x: number, y: number, size: number) => Uint8ClampedArray | Uint8Array,
  f: { u: number; v: number; d: number },
  frame: [number, number],
) {
  const r0 = f.d / 2;
  if (r0 < 5) return null; // 너무 작으면 1px 이 몇 % 라 더 나아지지 않는다
  const R = Math.ceil(1.7 * r0) + 3;
  const ox = Math.round(f.u) - R;
  const oy = Math.round(f.v) - R;
  const n = 2 * R;
  let rgba: ArrayLike<number> = region(ox, oy, n);
  const c0: [number, number] = [f.u - ox, f.v - oy];
  // 어두운 영상은 공과 잔디의 차이가 작고 잡음은 크다. 그대로 보면 그늘진 테두리가 바탕에 묻혀 안쪽으로 7~11% 작게 잡힌다 —
  // 잡음을 고르게 펴고, 밝기에 맞춰 잡음 크기도 줄여 본다
  const inside: number[] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      if (Math.hypot(x - c0[0], y - c0[1]) < 0.9 * r0) inside.push(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
    }
  const bright = brightness(inside);
  if (bright < 1) rgba = blurRgba(rgba, n);
  const noise = RIM_NOISE * bright;
  // 바탕색: 공 둘레 고리의 중앙값과 퍼짐(공분산). 잔디는 밝기가 들쭉날쭉하므로 그 방향의 차이는 작게, 색이 다른 것은 크게 본다
  const ring: number[][] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const q = Math.hypot(x - c0[0], y - c0[1]) / r0;
      const i = (y * n + x) * 4;
      if (q > 1.3 && q < 1.65) ring.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
    }
  const bg = [0, 1, 2].map((k) => ring.map((p) => p[k]).sort((p, q) => p - q)[ring.length >> 1]);
  // 고리에 걸린 다리·표시물이 퍼짐을 키우지 않게 바탕에 가까운 70% 만 쓴다
  const off = (p: ArrayLike<number>, i = 0) => [p[i] - bg[0], p[i + 1] - bg[1], p[i + 2] - bg[2]];
  const core = ring.map((p) => off(p)).sort((p, q) => Math.hypot(...p) - Math.hypot(...q)).slice(0, Math.ceil(0.7 * ring.length));
  const S = [0, 1, 2].map((a) => [0, 1, 2].map((b) => core.reduce((s, p) => s + p[a] * p[b], 0) / core.length + (a === b ? noise ** 2 : 0)));
  const D = det3(S);
  const inv = [0, 1, 2].map((a) =>
    [0, 1, 2].map((b) => (S[(b + 1) % 3][(a + 1) % 3] * S[(b + 2) % 3][(a + 2) % 3] - S[(b + 1) % 3][(a + 2) % 3] * S[(b + 2) % 3][(a + 1) % 3]) / D),
  );
  const diff: GrayImage = { width: n, height: n, data: new Float32Array(n * n) };
  for (let i = 0; i < n * n; i++) {
    const p = off(rgba, i * 4);
    let q = 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) q += p[a] * inv[a][b] * p[b];
    diff.data[i] = Math.min(RIM_CAP, Math.sqrt(Math.max(0, q)));
  }

  // 늘어난 방향(화면 가운데 → 공)과 비율
  const ex = f.u - frame[0] / 2;
  const ey = f.v - frame[1] / 2;
  const el = Math.hypot(ex, ey) || 1;
  const q0 = Math.hypot(1, el / (0.74 * Math.max(...frame)));
  const along = (x: number, y: number, k: number): [number, number] => {
    const a = (((x - c0[0]) * ex + (y - c0[1]) * ey) / el) * (k - 1);
    return [x + (a * ex) / el, y + (a * ey) / el];
  };

  const N = 90;
  // 방향마다 경계 후보 (x, y, 무게). 바로 밖이 바탕색이면 진짜 테두리일 가능성이 크고, 밖도 바탕이 아니면(무늬·다리·그림자) 약하게 본다
  const cand: [number, number, number][][] = [];
  for (let k = 0; k < N; k++) {
    const dx = Math.cos((k / N) * 2 * Math.PI);
    const dy = Math.sin((k / N) * 2 * Math.PI);
    const at = (r: number) => bil(diff, c0[0] + dx * r, c0[1] + dy * r);
    const g: number[] = [];
    for (let r = 0.75 * r0; r <= 1.45 * r0; r += 0.25) g.push(at(r - 0.75) - at(r + 0.75));
    const c: [number, number, number][] = [];
    for (let i = 1; i < g.length - 1; i++)
      if (g[i] > 0.12 * RIM_CAP && g[i] >= g[i - 1] && g[i] > g[i + 1]) {
        const r = 0.75 * r0 + 0.25 * i;
        const out = (at(r + 1.5) + at(r + 2.25) + at(r + 3)) / 3;
        c.push([...along(c0[0] + dx * r, c0[1] + dy * r, 1 / q0), out < 0.4 * RIM_CAP ? 1 : 0.3]);
      }
    cand.push(c);
  }
  const tol = Math.max(0.7, 0.025 * r0);
  const votes = (x: number, y: number, r: number) => {
    let s = 0;
    for (const c of cand) {
      let w = 0;
      for (const p of c) {
        const e = Math.abs(Math.hypot(p[0] - x, p[1] - y) - r) / (2 * tol);
        if (e < 1) w = Math.max(w, p[2] * (1 - e * e));
      }
      s += w;
    }
    return s;
  };
  let best = { s: 0, x: 0, y: 0, r: 0 };
  const st = Math.max(0.5, 0.025 * r0);
  // 대부분은 처음 원 가까이에 있다. 거기 없으면(처음 원이 많이 작게 잡힘) 넓게 한 번 더
  for (const [rMax, move] of [[1.22, 0.18], [1.4, 0.3]]) {
    for (let r = 0.92 * r0; r <= rMax * r0; r += st)
      for (let x = c0[0] - move * r0; x <= c0[0] + move * r0; x += st)
        for (let y = c0[1] - move * r0; y <= c0[1] + move * r0; y += st) {
          const s = votes(x, y, r);
          if (s > best.s) best = { s, x, y, r };
        }
    if (best.s >= 0.45 * N) break;
  }
  if (best.s < 0.45 * N) return null;
  let c = { cx: best.x, cy: best.y, r: best.r };
  for (let it = 0; it < 3; it++) {
    const P: [number, number][] = [];
    for (const l of cand) {
      const near = l.map((p) => ({ p, e: Math.abs(Math.hypot(p[0] - c.cx, p[1] - c.cy) - c.r) })).sort((a, b) => a.e - b.e)[0];
      if (near && near.e < 1.5 * tol) P.push([near.p[0], near.p[1]]);
    }
    const q = P.length >= 0.4 * N ? circleLsq(P) : null;
    if (!q) return null;
    c = q;
  }
  const [u, v] = along(c.cx, c.cy, q0);
  return { u: u + ox, v: v + oy, d: 2 * c.r * Math.sqrt(q0), score: best.s / N };
}

/** 공 둘레 명도들 → 낮의 공보다 얼마나 어두운지 (1 = 낮). 저녁·어두운 영상의 공은 회색으로 찍힌다 */
export function brightness(gray: ArrayLike<number>): number {
  const hi = Array.from(gray).sort((a, b) => a - b)[Math.floor(0.9 * gray.length)];
  return hi < 170 ? Math.max(0.3, hi / 250) : 1;
}

/**
 * 날아가는 공으로 볼 수 있는 가장 진한 색 (RGB 최대−최소). 흰 공이면 차는 사람의 팔·다리 살색이 빠지고, 색이 있는 공이면 넉넉히 본다.
 * rgba: 멈춘 공 안쪽 조각, minGray: 공으로 보는 밝기 (무늬의 어두운 곳은 빼고 잰다)
 */
export function maxChroma(rgba: ArrayLike<number>, minGray: number): number {
  const c: number[] = [];
  for (let i = 0; i < rgba.length; i += 4) {
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
    if ((r + g + b) / 3 > minGray) c.push(Math.max(r, g, b) - Math.min(r, g, b));
  }
  if (c.length < 10) return 90;
  // 날아갈 때는 번져서 바탕색이 섞인다 — 여유를 둔다
  return Math.max(50, Math.min(90, c.sort((a, b) => a - b)[Math.floor(0.9 * c.length)] + 30));
}

/** 5×5 로 고르게 편 n×n RGBA (잡음 줄이기) */
function blurRgba(a: ArrayLike<number>, n: number): Float32Array {
  const k = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];
  const at = (i: number) => Math.max(0, Math.min(n - 1, i));
  const t = new Float32Array(n * n * 4);
  const o = new Float32Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) for (let i = -2; i <= 2; i++) t[(y * n + x) * 4 + c] += k[i + 2] * a[(y * n + at(x + i)) * 4 + c];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) for (let i = -2; i <= 2; i++) o[(y * n + x) * 4 + c] += k[i + 2] * t[(at(y + i) * n + x) * 4 + c];
  return o;
}

/**
 * 사람이 공 근처를 탭했을 때의 공 맞춤 (화면·검사 도구 공용). goalPx = 골대 높이(px), region = 화면 조각 읽기, frame = 화면 크기.
 * 보통 공 지름은 골대 높이의 0.6배를 넘지 않지만, 공이 폰에서 3 m 안팎이면 더 크다. 그때 보통 범위로 맞추면
 * 공 안쪽 무늬를 테두리로 보고 작게 잡으므로, 큰 공도 따로 찾아(bigBall) 있으면 그쪽을 쓴다.
 */
export function fitTappedBall(
  region: (x: number, y: number, size: number) => Uint8ClampedArray | Uint8Array,
  tap: [number, number],
  goalPx: number,
  frame: [number, number],
): { u: number; v: number; d: number } | null {
  const fit = (p: [number, number], R: number, lo: number, hi: number) => {
    const x = Math.round(p[0]) - R;
    const y = Math.round(p[1]) - R;
    const f = fitRestBall(toGray(region(x, y, 2 * R), 2 * R, 2 * R), R, R, lo, hi);
    return f && { u: f.u + x, v: f.v + y, d: f.d };
  };
  const small = (p: [number, number]) => {
    const a = fit(p, Math.round(Math.max(40, 0.35 * goalPx)), Math.max(3, 0.03 * goalPx), 0.3 * goalPx);
    return a && a.d > 0.08 * goalPx && a.d < 0.7 * goalPx ? a : null;
  };
  const near = small(tap);
  const big = bigBall(region, tap, goalPx);
  const first = big && (!near || big.d > 1.2 * near.d) ? big : near;
  // 시작 원이 어긋났으면 한 번에 다 못 옮겨 간다 → 나아지는 동안 거기서 다시 맞춘다
  const rim = (q: { u: number; v: number; d: number }) => {
    let o = outerRim(region, q, frame);
    for (let k = 0; o && o.score < RIM_SURE && k < 2; k++) {
      const n = outerRim(region, o, frame);
      if (!n || n.score < o.score + RIM_BETTER) break;
      o = n;
    }
    return o;
  };
  let best = first && rim(first);
  // 공이 작거나 옆에 흰 줄이 있으면 탭한 자리에서 맞춘 원이 줄까지 묶는다. 탭한 곳 둘레에서 '사방이 바탕보다 밝은 원' 을 찾아 거기서 맞춘다
  if (!best || best.score < RIM_SURE)
    for (const q of [...(big ? [big] : []), ...roundSpots(region, tap, goalPx)]) {
      const o = rim(q);
      if (!o) continue;
      // 공 무늬 안의 작은 원도 온전해 보일 수 있다. 큰 원이 작은 원을 품고 비슷하게 온전하면 큰 쪽이 공이다
      const holds = (a: typeof o, b: typeof o) => a.d > 1.2 * b.d && Math.hypot(a.u - b.u, a.v - b.v) < 0.5 * a.d && a.score >= 0.85 * b.score;
      if (!best || holds(o, best) || (o.score > best.score + RIM_BETTER && !holds(best, o))) best = o;
    }
  // 공 옆에 다리·그림자가 있으면 탭한 자리가 몇 px 만 달라도 그것까지 묶은 큰 원이 잡힌다.
  // 테두리가 온전히 이어지지 않으면 탭한 곳 둘레 여러 자리에서 다시 맞춰 보고, 가장 온전한 원을 고른다
  for (const [dx, dy] of TAP_AROUND) {
    if (best && best.score >= RIM_SURE) break;
    const f = small([tap[0] + dx * goalPx, tap[1] + dy * goalPx]);
    const o = f && rim(f);
    if (o && (!best || o.score > best.score)) best = o;
  }
  const f = best ?? first;
  return f && { u: f.u, v: f.v, d: f.d };
}

/** 테두리의 이만큼이 한 원 위에 이어지면 공을 제대로 잡은 것으로 본다 (맞는 원 0.63 이상, 다리·그림자를 묶은 원 0.55 이하) */
const RIM_SURE = 0.6;
/** 이미 맞춘 원을 다른 원으로 바꾸려면 이만큼은 더 온전해야 한다 (비슷한 원 사이에서 흔들리지 않게) */
const RIM_BETTER = 0.08;
/** 처음 탭한 곳에서 안 되면 공을 맞춰 볼 시작 자리 (탭한 곳에서, 골대 높이의 배수) */
const TAP_AROUND: [number, number][] = [[0.07, 0], [-0.07, 0], [0, 0.07], [0, -0.07], [0.12, 0.12], [-0.12, 0.12], [0.12, -0.12], [-0.12, -0.12]];

/** 탭한 곳 둘레(골대 높이의 0.17배)에서 원 안쪽이 바로 바깥보다 거의 모든 방향으로 밝은 자리들. 가장 뚜렷한 것부터 최대 4곳 */
function roundSpots(region: (x: number, y: number, size: number) => Uint8ClampedArray | Uint8Array, tap: [number, number], goalPx: number) {
  const reach = Math.max(8, 0.17 * goalPx);
  const rMax = Math.max(12, 0.24 * goalPx);
  const R = Math.ceil(reach + 1.3 * rMax) + 2;
  const ox = Math.round(tap[0]) - R;
  const oy = Math.round(tap[1]) - R;
  const img = toGray(region(ox, oy, 2 * R), 2 * R, 2 * R);
  const dirs: [number, number][] = [];
  for (let deg = 0; deg < 360; deg += 15) if (deg <= 40 || deg >= 140) dirs.push([Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]);
  const d = new Float32Array(dirs.length);
  const all: { s: number; x: number; y: number; r: number }[] = [];
  for (let r = Math.max(5, 0.04 * goalPx); r <= rMax; r *= 1.1) {
    const st = Math.max(1, 0.14 * r);
    const gap = Math.max(1.5, 0.15 * r);
    let top = { s: 4, x: 0, y: 0, r: 0 };
    for (let x = R - reach; x <= R + reach; x += st)
      for (let y = R - reach; y <= R + reach; y += st) {
        for (let k = 0; k < dirs.length; k++) {
          const [a, b] = dirs[k];
          d[k] = bil(img, x + a * (r - gap), y + b * (r - gap)) - bil(img, x + a * (r + gap), y + b * (r + gap));
        }
        d.sort();
        const s = d[Math.floor(0.2 * d.length)];
        if (s > top.s) top = { s, x, y, r };
      }
    if (top.r) all.push(top);
  }
  const out: { u: number; v: number; d: number }[] = [];
  for (const c of all.sort((a, b) => b.s - a.s)) {
    if (out.length === 4) break;
    const q = { u: c.x + ox, v: c.y + oy, d: 2 * c.r };
    if (!out.some((o) => Math.hypot(o.u - q.u, o.v - q.v) < 0.25 * o.d && Math.abs(o.d / q.d - 1) < 0.25)) out.push(q);
  }
  return out;
}

/**
 * 골대 높이의 0.45~1.3배로 보이는 큰 공 (폰 바로 앞). 무늬가 크게 보여 테두리 하나하나로는 헷갈리므로,
 * '원 바로 안쪽이 바로 바깥(잔디)보다 밝다' 가 거의 모든 방향에서 맞는 원을 고른 뒤 테두리로 다듬는다.
 */
function bigBall(region: (x: number, y: number, size: number) => Uint8ClampedArray | Uint8Array, tap: [number, number], goalPx: number) {
  const R = Math.round(Math.max(60, 1.1 * goalPx));
  const ox = Math.round(tap[0]) - R;
  const oy = Math.round(tap[1]) - R;
  const img = toGray(region(ox, oy, 2 * R), 2 * R, 2 * R);
  const dirs: [number, number][] = [];
  for (let k = 0; k < 40; k++) {
    const deg = k * 9;
    if (deg <= 40 || deg >= 140) dirs.push([Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]);
  }
  // 방향별 (안쪽 - 바깥쪽) 밝기의 하위 20% 값
  const score = (x: number, y: number, r: number) => {
    const d = dirs.map(([a, b]) => {
      const at = (k: number) => bil(img, x + a * r * k, y + b * r * k);
      return (at(0.84) + at(0.92)) / 2 - (at(1.08) + at(1.16)) / 2;
    });
    if (d.some(Number.isNaN)) return -Infinity;
    return d.sort((p, q) => p - q)[Math.floor(0.2 * d.length)];
  };
  // 저녁에는 공과 잔디의 밝기 차이가 작다 → 탭한 곳(공) 밝기에 맞춰 기준을 낮춘다
  const at0: number[] = [];
  const h = Math.round(0.12 * goalPx);
  for (let y = R - h; y <= R + h; y++) for (let x = R - h; x <= R + h; x++) at0.push(img.data[y * 2 * R + x]);
  let best = { s: brightness(at0) < 1 ? 5 : 15, x: 0, y: 0, r: 0 };
  for (let r = 0.225 * goalPx; r <= 0.65 * goalPx; r *= 1.06) {
    const st = Math.max(1.5, 0.08 * r);
    for (let x = R - 0.6 * r; x <= R + 0.6 * r; x += st)
      for (let y = R - 0.6 * r; y <= R + 0.6 * r; y += st) {
        const v = score(x, y, r);
        if (v > best.s) best = { s: v, x, y, r };
      }
  }
  if (!best.r) return null;
  // 검은 무늬가 가장자리에 걸리면 고른 원이 작고 치우칠 수 있다 — 바깥쪽을 넉넉히 보고 맞춘 뒤 새 중심에서 다시 맞춘다
  let f = { u: best.x, v: best.y, d: 2 * best.r, resid: 0 };
  for (let k = 0; k < 4; k++) {
    const r = f.d / 2;
    const wide = fitRestBall(img, f.u, f.v, 0.8 * r, 1.45 * r);
    const g = wide && wide.resid < 0.02 * wide.d ? wide : k ? null : fitRestBall(img, f.u, f.v, 0.85 * r, 1.15 * r);
    if (!g) {
      if (!k) return null;
      break;
    }
    const moved = Math.hypot(g.u - f.u, g.v - f.v) + Math.abs(g.d - f.d);
    f = { u: g.u, v: g.v, d: g.d, resid: g.resid };
    if (moved < 0.01 * f.d) break;
  }
  if (Math.abs(f.d / (2 * best.r) - 1) > 0.4) return null;
  return { u: f.u + ox, v: f.v + oy, d: f.d };
}

// ------------------------------------------------------------ 킥 순간 찾기
/**
 * 멈춘 공 자리의 작은 조각이 기준(탭한 장면)과 얼마나 다른지 시계열로 받아,
 * '끝까지 계속 달라진 구간'의 시작 = 발이 공에 닿기 직전을 돌려준다.
 */
export class KickFinder {
  private series: { t: number; d: number }[] = [];
  /** 손으로 찍어 화면이 조금씩 움직이면 멈춘 공도 화면에서 밀린다 — 그만큼 따라간 위치 (px) */
  private ox = 0;
  private oy = 0;
  private readonly ref: Float32Array;
  /**
   * ref: 멈춘 공 둘레 (2·half+1)² 명도. reach: 공이 화면에서 밀려도 따라갈 최대 거리 (px)
   * push 에는 같은 중심으로 (2·(half+reach)+1)² 창을 넘긴다.
   */
  constructor(ref: Float32Array, private readonly half: number, readonly reach = 0) {
    this.ref = centered(ref);
  }

  /** 공이 그대로 있던 마지막 순간까지 따라간 화면 밀림 (px) */
  get drift(): [number, number] {
    return [this.ox, this.oy];
  }

  static patch(img: GrayImage, cx: number, cy: number, half: number): Float32Array {
    const n = 2 * half + 1;
    const out = new Float32Array(n * n);
    for (let j = -half, k = 0; j <= half; j++) {
      for (let i = -half; i <= half; i++, k++) {
        const x = Math.min(img.width - 1, Math.max(0, Math.round(cx + i)));
        const y = Math.min(img.height - 1, Math.max(0, Math.round(cy + j)));
        out[k] = img.data[y * img.width + x];
      }
    }
    return out;
  }

  /** win: 멈춘 공 중심의 (2·(half+reach)+1)² 명도 */
  push(t: number, win: Float32Array, thr = 14) {
    const n = 2 * this.half + 1;
    const wn = 2 * (this.half + this.reach) + 1;
    const step = this.reach > 0 ? 4 : 0;
    let best = Infinity;
    let bx = this.ox;
    let by = this.oy;
    const buf = new Float32Array(n * n);
    for (let dy = this.oy - step; dy <= this.oy + step; dy++) {
      if (Math.abs(dy) > this.reach) continue;
      for (let dx = this.ox - step; dx <= this.ox + step; dx++) {
        if (Math.abs(dx) > this.reach) continue;
        // 밝기가 조금 바뀌어도(노출) 같게 보도록 평균을 뺀 차이
        let m = 0;
        for (let j = 0, k = 0; j < n; j++) {
          const row = (j + this.reach + dy) * wn + this.reach + dx;
          for (let i = 0; i < n; i++, k++) {
            buf[k] = win[row + i];
            m += buf[k];
          }
        }
        m /= buf.length;
        let s = 0;
        for (let k = 0; k < buf.length; k++) s += Math.abs(buf[k] - m - this.ref[k]);
        if (s < best) {
          best = s;
          bx = dx;
          by = dy;
        }
      }
    }
    const d = best / (n * n);
    // 공이 그대로 있을 때만 따라간다 (떠난 뒤엔 다른 것을 쫓지 않게)
    if (d <= thr) {
      this.ox = bx;
      this.oy = by;
    }
    this.series.push({ t, d });
  }

  /** 끝에서부터 계속 '달라진' 상태였던 시간(초) */
  goneFor(thr = 14): number {
    const s = this.series;
    let i = s.length - 1;
    while (i >= 0 && s[i].d > thr) i--;
    return i < s.length - 1 ? s[s.length - 1].t - s[i + 1].t : 0;
  }

  /** 반환: 변화 시작 시각 (없으면 null) */
  result(thr = 14): number | null {
    const s = this.series;
    if (s.length < 5) return null;
    // 끝에서부터 거슬러 올라가며 '달라진' 상태가 이어지는 구간을 찾는다 (짧은 되돌림 3프레임까지 허용)
    let i = s.length - 1;
    let tail = 0;
    while (i >= 0 && s[i].d > thr) {
      i--;
      tail++;
    }
    if (tail < 3) {
      // 끝부분에 다른 물체가 들어왔을 수도 있다 — 가장 긴 '달라진' 구간을 쓴다
      let bestStart = -1;
      let bestLen = 0;
      let st = -1;
      for (let k = 0; k < s.length; k++) {
        if (s[k].d > thr) {
          if (st < 0) st = k;
          if (k - st + 1 > bestLen) {
            bestLen = k - st + 1;
            bestStart = st;
          }
        } else st = -1;
      }
      return bestLen >= 5 ? s[bestStart].t : null;
    }
    let start = i + 1;
    for (;;) {
      let j = start - 1;
      let gap = 0;
      while (j >= 0 && s[j].d <= thr && gap < 3) {
        j--;
        gap++;
      }
      if (j >= 0 && s[j].d > thr && gap < 3) {
        while (j >= 0 && s[j].d > thr) j--;
        start = j + 1;
      } else break;
    }
    return s[start].t;
  }
}

function centered(p: Float32Array): Float32Array {
  let m = 0;
  for (let i = 0; i < p.length; i++) m += p[i];
  m /= p.length || 1;
  return p.map((v) => v - m);
}

// ------------------------------------------------------------ 추적
interface Blob {
  x: number;
  y: number;
  dia: number;
  area: number;
  center?: [number, number, number];
}

export interface TrackerSetup {
  /** 멈춘 공 (기준 좌표) */
  rest: { u: number; v: number; d: number };
  /** 골대 중앙 (기준 좌표) — 공이 날아가는 대략의 방향 */
  goalCenter: [number, number];
  /** 골대 네 모서리 — 공이 날아갈 수 있는 방향의 폭 */
  goalCorners?: [number, number][];
  /** 이 시각 이후부터 공이 떠난 것을 찾는다 (KickFinder 결과) */
  tStart: number;
  /** 처리 해상도 / 1920 */
  scale: number;
  /** 밝기 문턱 (기본 120) */
  minGray?: number;
  /** 공 밝기 (1 = 낮). 어두우면 밝기 문턱을 그만큼 낮춘다 */
  bright?: number;
  /** 이보다 색이 진하면(RGB 최대−최소) 공으로 보지 않는다 — 멈춘 공에서 잰 값 (maxChroma). 기본 90 */
  chroma?: number;
  /**
   * 카메라 → 멈춘 공 깊이 (m). 폰 바로 앞에 놓인 공은 차이자마자 화면에서 빠르게 작아지고 느려진다 —
   * 그만큼 크기·속도 조건을 풀어 준다. 비우면 예전처럼 '공 크기가 크게 변하지 않는다'고 본다.
   */
  restDepthM?: number;
  /** 앞서 공인 줄 알고 따라갔다가 놓친 것(차는 사람의 흰 양말 등)의 자취 — 날아가기 시작하는 공을 찾을 때 뺀다 */
  avoid?: TrackPoint[];
  /** 공까지 이보다 가까우면 폰 바로 앞 공으로 본다 (m). 비우면 NEAR_M */
  nearM?: number;
  /**
   * 앞서 잡은 점들로 t 초에 공이 보일 자리와 지름 (px)을 3D 궤적으로 내다본다. 넘겨주면 공이 차는 사람의 팔·다리 뒤로
   * 들어가도 다시 나올 때까지 (HIDDEN_MAX) 그 자리에서 기다리고, 온전히 보이는 둥근 공만 점으로 받는다.
   */
  foresee?: (pts: TrackPoint[], t: number) => { u: number; v: number; d: number } | null;
}

/** 폰 바로 앞 공으로 보는 거리 (m) */
export const NEAR_M = 4;
/** 가려진 공을 기다리는 시간 (초) */
const HIDDEN_MAX = 0.4;

export function blobsIn(c: Crop, prev: Crop, next: Crop, x0: number, y0: number, x1: number, y1: number, minGray: number, bright = 1, chroma = 90): Blob[] {
  const w = c.width;
  x0 = Math.max(0, Math.floor(x0));
  y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(w, Math.ceil(x1));
  y1 = Math.min(c.height, Math.ceil(y1));
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw < 3 || bh < 3) return [];
  const minDiff = Math.max(10, 25 * bright);
  const m = new Uint8Array(bw * bh);
  const a = c.data;
  const p = prev.data;
  const n = next.data;
  for (let y = 0; y < bh; y++) {
    let k = ((y + y0) * w + x0) * 4;
    for (let x = 0; x < bw; x++, k += 4) {
      const r = a[k], g = a[k + 1], b = a[k + 2];
      const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
      const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
      if ((r + g + b) / 3 <= minGray || mx - mn >= chroma) continue;
      const dp = Math.max(Math.abs(r - p[k]), Math.abs(g - p[k + 1]), Math.abs(b - p[k + 2]));
      if (dp <= minDiff) continue;
      const dn = Math.max(Math.abs(r - n[k]), Math.abs(g - n[k + 1]), Math.abs(b - n[k + 2]));
      if (dn <= minDiff) continue;
      m[y * bw + x] = 1;
    }
  }
  // 8-연결 성분
  const lab = new Int32Array(bw * bh);
  const out: Blob[] = [];
  const stack: number[] = [];
  let next_ = 1;
  for (let i = 0; i < m.length; i++) {
    if (!m[i] || lab[i]) continue;
    let sx = 0, sy = 0, cnt = 0, minx = 1e9, maxx = -1, miny = 1e9, maxy = -1;
    lab[i] = next_;
    stack.push(i);
    while (stack.length) {
      const q = stack.pop()!;
      const qx = q % bw;
      const qy = (q - qx) / bw;
      sx += qx; sy += qy; cnt++;
      if (qx < minx) minx = qx;
      if (qx > maxx) maxx = qx;
      if (qy < miny) miny = qy;
      if (qy > maxy) maxy = qy;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = qy + dy;
        if (yy < 0 || yy >= bh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = qx + dx;
          if (xx < 0 || xx >= bw) continue;
          const j = yy * bw + xx;
          if (m[j] && !lab[j]) {
            lab[j] = next_;
            stack.push(j);
          }
        }
      }
    }
    next_++;
    if (cnt < 3) continue;
    out.push({ x: sx / cnt + x0 + c.ox, y: sy / cnt + y0 + c.oy, dia: Math.max(maxx - minx + 1, maxy - miny + 1), area: cnt });
  }
  return out;
}

/**
 * 공 윤곽의 중심. blobsIn 은 밝은 점만 모아 무게중심을 잡으므로, 그늘진 아래쪽과 검은 무늬가 빠져
 * 중심이 공 지름의 10~20% 만큼 위로 치우친다 (멀어질수록 작아지는 치우침이라 속도가 빠르게 나온다).
 * 여기서는 밝기와 상관없이 앞뒤 장면과 달라진 점을 모두 모아, 여러 방향으로 가장 바깥까지의 거리로 중심을 푼다.
 * 발·그림자가 붙어 둥글지 않으면 null (밝은 점 중심을 그대로 쓴다).
 */
export function ballCenter(c: Crop, prev: Crop, next: Crop, b: Blob, bright = 1): [number, number, number] | null {
  const bx = b.x - c.ox;
  const by = b.y - c.oy;
  const half = Math.ceil(0.85 * b.dia) + 2;
  const x0 = Math.max(0, Math.round(bx) - half);
  const y0 = Math.max(0, Math.round(by) - half);
  const x1 = Math.min(c.width, Math.round(bx) + half + 1);
  const y1 = Math.min(c.height, Math.round(by) + half + 1);
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw < 3 || bh < 3) return null;
  const m = new Uint8Array(bw * bh);
  const a = c.data;
  const minDiff = Math.max(8, 20 * bright);
  const far = (q: Crop['data'], k: number) => Math.max(Math.abs(a[k] - q[k]), Math.abs(a[k + 1] - q[k + 1]), Math.abs(a[k + 2] - q[k + 2])) > minDiff;
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) {
      const k = ((y + y0) * c.width + x + x0) * 4;
      if (far(prev.data, k) && far(next.data, k)) m[y * bw + x] = 1;
    }
  // 공 가운데에서 이어진 점만
  const stack: number[] = [];
  const seed = Math.max(1.5, 0.4 * b.dia);
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++)
      if (m[y * bw + x] === 1 && Math.hypot(x + x0 - bx, y + y0 - by) <= seed) {
        m[y * bw + x] = 2;
        stack.push(y * bw + x);
      }
  const N = 24;
  const cs = Array.from({ length: N }, (_, i) => [Math.cos((2 * Math.PI * i) / N), Math.sin((2 * Math.PI * i) / N)]);
  const h = new Float64Array(N).fill(-Infinity);
  while (stack.length) {
    const q = stack.pop()!;
    const x = q % bw;
    const y = (q - x) / bw;
    for (let i = 0; i < N; i++) h[i] = Math.max(h[i], x * cs[i][0] + y * cs[i][1]);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= bw || yy >= bh || m[yy * bw + xx] !== 1) continue;
        m[yy * bw + xx] = 2;
        stack.push(yy * bw + xx);
      }
  }
  if (!Number.isFinite(h[0])) return null;
  // h(방향) = 중심·방향 + 반지름
  let cx = 0;
  let cy = 0;
  let r = 0;
  for (let i = 0; i < N; i++) {
    cx += (2 / N) * h[i] * cs[i][0];
    cy += (2 / N) * h[i] * cs[i][1];
    r += h[i] / N;
  }
  let dev = 0;
  for (let i = 0; i < N; i++) dev = Math.max(dev, Math.abs((h[i] + h[(i + N / 2) % N]) / 2 - r), Math.abs(h[i] - cx * cs[i][0] - cy * cs[i][1] - r));
  const x = cx + x0 + c.ox;
  const y = cy + y0 + c.oy;
  if (r < 0.35 * b.dia || r > 0.8 * b.dia + 1 || dev > 0.25 * r + 1 || Math.hypot(x - b.x, y - b.y) > 0.35 * b.dia + 1) return null;
  return [x, y, r];
}

/**
 * 사슬의 화면 속도가 들쭉날쭉하지 않은지 (중앙값의 0.3~3배).
 * perspective: 폰 바로 앞 공은 멀어지며 화면 속도가 크게 줄어든다 — 그땐 이웃한 두 구간끼리만 비교한다.
 */
function steadySpeed(c: TrackPoint[], perspective = false): boolean {
  const sp: number[] = [];
  for (let i = 1; i < c.length; i++) sp.push(Math.hypot(c[i].u - c[i - 1].u, c[i].v - c[i - 1].v) / Math.max(1e-3, c[i].t - c[i - 1].t));
  const m = [...sp].sort((a, b) => a - b)[Math.floor(sp.length / 2)];
  if (sp.filter((v) => v < 0.3 * m || v > 3 * m).length <= 1) return true;
  if (!perspective) return false;
  let bad = 0;
  for (let i = 1; i < sp.length; i++) {
    const r = sp[i] / Math.max(1e-6, sp[i - 1]);
    // 멀어지는 공: 한 프레임에 절반 넘게 느려질 수 있지만, 갑자기 빨라지지는 않는다
    if (r < 0.25 || r > 2) bad++;
  }
  return bad <= 1;
}

function polyPredict(pts: TrackPoint[], t: number): [number, number] {
  const a = pts.slice(-8);
  const deg = a.length >= 6 ? 2 : 1;
  const t0 = a[a.length - 1].t;
  const fit = (vals: number[]) => {
    // 최소제곱 다항식 (시간은 마지막 점 기준으로 이동해 조건수를 낮춘다)
    const n = deg + 1;
    const A = Array.from({ length: n }, () => new Array(n).fill(0));
    const b = new Array(n).fill(0);
    a.forEach((p, i) => {
      const x = p.t - t0;
      const pw = [1, x, x * x];
      for (let r = 0; r < n; r++) {
        b[r] += pw[r] * vals[i];
        for (let c = 0; c < n; c++) A[r][c] += pw[r] * pw[c];
      }
    });
    // 가우스 소거
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      [A[c], A[piv]] = [A[piv], A[c]];
      [b[c], b[piv]] = [b[piv], b[c]];
      if (Math.abs(A[c][c]) < 1e-12) return vals[vals.length - 1];
      for (let r = c + 1; r < n; r++) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const co = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = b[r];
      for (let k = r + 1; k < n; k++) s -= A[r][k] * co[k];
      co[r] = s / A[r][r];
    }
    const x = t - t0;
    return co[0] + co[1] * x + (deg === 2 ? co[2] * x * x : 0);
  };
  return [fit(a.map((p) => p.u)), fit(a.map((p) => p.v))];
}

export class BallTracker {
  private buf: Crop[] = [];
  private hist: { t: number; blobs: Blob[] }[] = [];
  pts: TrackPoint[] = [];
  private miss = 0;
  /** 사슬로 잡은 점 수 — 그 직후 몇 프레임은 최근 3점으로만 예측한다 (킥 직후 점은 발과 겹쳐 흔들림) */
  private acqAt = 0;
  private dtFrame = 1 / 60;
  mode: 'acquire' | 'track' | 'done' = 'acquire';
  reason = '';
  private readonly bp: number;
  private readonly s: number;
  private readonly minGray: number;
  private readonly bright: number;
  private readonly dir: [number, number];
  private readonly cosCone: number;
  /** 멈춘 공 → 골대 가운데 화면 거리 (px) */
  private readonly goalDist: number;

  constructor(private readonly setup: TrackerSetup) {
    this.bp = Math.max(4, setup.rest.d);
    this.s = setup.scale;
    this.bright = setup.bright ?? 1;
    this.minGray = setup.minGray ?? 120 * this.bright;
    const gx = setup.goalCenter[0] - setup.rest.u;
    const gy = setup.goalCenter[1] - setup.rest.v;
    const gn = Math.hypot(gx, gy) || 1;
    this.dir = [gx / gn, gy / gn];
    this.goalDist = gn;
    // 골대 모서리들이 멈춘 공에서 보이는 방향 폭 + 25° 여유. 공이 떠오르며 화면에선 더 위로 가므로 최소 ±70°
    let half = 70;
    for (const [cx, cy] of setup.goalCorners ?? []) {
      const dx = cx - setup.rest.u;
      const dy = cy - setup.rest.v;
      const c = (dx * this.dir[0] + dy * this.dir[1]) / (Math.hypot(dx, dy) || 1);
      half = Math.max(half, (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI + 25);
    }
    this.cosCone = Math.cos((Math.min(85, half) * Math.PI) / 180);
  }

  push(frame: Crop) {
    if (this.mode === 'done') return;
    this.buf.push(frame);
    if (this.buf.length > 7) this.buf.shift();
    if (this.buf.length < 7) return;
    const c = this.buf[3];
    this.dtFrame = Math.max(1 / 240, (this.buf[6].t - this.buf[0].t) / 6);
    if (c.t < this.setup.tStart) return;
    if (this.mode === 'acquire') this.acquireStep(c);
    else this.trackStep(c);
  }

  /**
   * 찬 뒤 el 초에 공이 화면에서 작아질 수 있는 최대 비율 (1 = 그대로).
   * 공이 초속 40 m 로 곧장 멀어진다고 보고 깊이로 계산한다. 폰 바로 앞 공이 아니면 1.
   */
  private shrink(el: number): number {
    const z = this.setup.restDepthM;
    // 평소 거리의 공은 몇 프레임 사이에 크게 작아지지 않는다 — 예전 문턱 그대로 (발 근처 작은 조각을 공으로 잡지 않게)
    if (!this.near || !z || !(z > 0)) return 1;
    return Math.min(1, z / (z + 40 * Math.max(0, el + 0.05)));
  }

  /** 폰 바로 앞 공 — 날아가는 동안 화면 크기·속도가 크게 바뀐다 */
  private get near(): boolean {
    const z = this.setup.restDepthM;
    return !!z && z < (this.setup.nearM ?? NEAR_M);
  }

  private sizeOk(b: Blob): boolean {
    return b.dia <= 3 * this.bp + 6 && b.area <= 2.5 * this.bp * this.bp + 30;
  }

  private acquireStep(c: Crop) {
    const { rest, tStart } = this.setup;
    const bp = this.bp;
    const el = c.t - tStart;
    if (el > 1.0) {
      this.mode = 'done';
      this.reason = '공이 날아가기 시작하는 장면을 찾지 못함';
      return;
    }
    // 공 속도 상한: 초속 35 m 가 화면에서 공 지름의 약 160배/초
    const R = 3 * bp + 160 * bp * (el + 0.1);
    const blobs = blobsIn(c, this.buf[0], this.buf[6], rest.u - R - c.ox, rest.v - R - c.oy, rest.u + R - c.ox, rest.v + R - c.oy, this.minGray, this.bright, this.setup.chroma)
      .filter((b) => this.sizeOk(b))
      // 킥 직후의 공은 멈췄을 때 크기와 비슷하다 — 손가락·옷 주름 같은 작은 조각은 뺀다
      //  (폰 바로 앞 공은 멀어지며 빠르게 작아지므로 그만큼 아래 문턱을 낮춘다)
      .filter((b) => {
        const k = this.shrink(el);
        return b.dia >= Math.max(3 * this.s, 0.35 * bp * k) && b.area >= Math.max(6, 0.08 * bp * bp * k * k) && b.dia <= 1.3 * bp + 4 * this.s;
      })
      .filter((b) => {
        const dx = b.x - rest.u;
        const dy = b.y - rest.v;
        const d = Math.hypot(dx, dy);
        if (d > R || d < 1.0 * bp) return false;
        if (this.setup.avoid?.some((p) => Math.abs(p.t - c.t) < 0.5 * this.dtFrame && Math.hypot(p.u - b.x, p.v - b.y) < 0.5 * bp)) return false;
        // 골대 쪽 방향
        return (dx * this.dir[0] + dy * this.dir[1]) / d > this.cosCone;
      });
    for (const b of blobs) b.center = ballCenter(c, this.buf[0], this.buf[6], b, this.bright) ?? undefined;
    this.hist.push({ t: c.t, blobs });
    const chain = this.findChain();
    if (chain) {
      this.pts = chain;
      this.acqAt = chain.length;
      this.mode = 'track';
    }
  }

  /** 멈춘 공 자리에서 멀어지며 매끄럽게 이어지는 후보 6개 이상 */
  private findChain(): TrackPoint[] | null {
    const { rest } = this.setup;
    const bp = this.bp;
    const H = this.hist;
    let best: TrackPoint[] | null = null;
    for (let i = 0; i < H.length; i++) {
      for (const a of H[i].blobs) {
        const da = Math.hypot(a.x - rest.u, a.y - rest.v);
        const since = H[i].t - this.setup.tStart;
        if (da > 2.5 * bp + 60 * bp * Math.max(0, since)) continue; // 첫 점은 멈춘 자리 근처
        // 폰 바로 앞 공은 막 떠날 때 아직 크게 보인다 — 작은 조각에서 시작한 사슬은 공이 아니다
        if (this.near && a.dia < 0.4 * bp) continue;
        // 두 번째 점
        for (let j = i + 1; j <= Math.min(H.length - 1, i + 3); j++) {
          for (const b of H[j].blobs) {
            // 폰 바로 앞 공: 두 번째 점도 첫 점과 크기가 비슷한 속이 찬 덩어리여야 한다
            if (this.near && (b.dia < 0.45 * a.dia || b.dia > 1.8 * a.dia + 4 * this.s || b.area < 0.25 * b.dia * b.dia)) continue;
            const dt = H[j].t - H[i].t;
            const vx = (b.x - a.x) / dt;
            const vy = (b.y - a.y) / dt;
            const sp = Math.hypot(vx, vy);
            if (sp > 160 * bp || sp < 2 * bp) continue;
            const db = Math.hypot(b.x - rest.u, b.y - rest.v);
            if (db <= da) continue;
            // 두 점을 잇는 직선이 멈춘 공 근처를 지나야 한다
            const lx = b.x - a.x;
            const ly = b.y - a.y;
            const ln = Math.hypot(lx, ly) || 1;
            const perp = Math.abs((rest.u - a.x) * ly - (rest.v - a.y) * lx) / ln;
            if (perp > 1.5 * bp + 4 * this.s) continue;
            // 그 속도로 거슬러 가면 킥 순간(변화 시작 뒤)에 멈춘 자리에 있어야 한다
            if (da / sp > since + 0.08) continue;
            const chain: TrackPoint[] = [
              { t: H[i].t, u: a.x, v: a.y, dia: a.dia, center: a.center },
              { t: H[j].t, u: b.x, v: b.y, dia: b.dia, center: b.center },
            ];
            let miss = 0;
            // 폰 바로 앞 공은 펜스·나무 앞에서 몇 프레임 안 보이기도 한다 — 한 프레임 더 기다린다
            const maxMiss = this.near ? 3 : 2;
            for (let k = j + 1; k < H.length && miss <= maxMiss; k++) {
              const last = chain[chain.length - 1];
              const prev = chain[chain.length - 2];
              const dt0 = last.t - prev.t;
              const pvx = (last.u - prev.u) / dt0;
              const pvy = (last.v - prev.v) / dt0;
              const dt1 = H[k].t - last.t;
              const px = last.u + pvx * dt1;
              const py = last.v + pvy * dt1;
              // 킥 직후엔 발과 겹쳐 속도가 들쭉날쭉하므로 넉넉히
              const gate = 0.6 * Math.hypot(pvx, pvy) * dt1 + 0.5 * bp + 6 * this.s;
              let pick: Blob | null = null;
              let pd = Infinity;
              const dLast = Math.hypot(last.u - rest.u, last.v - rest.v);
              // 폰 바로 앞 공: 공다운(속이 찬, 직전 크기와 비슷한) 후보만 고른다.
              // (평소 거리 공에 쓰면 30fps 레퍼런스 04·05 가 깨져서 가까운 공에만 쓴다 — 회귀 검사 rv:suite)
              const inGate = H[k].blobs.filter((cnd) => Math.hypot(cnd.x - px, cnd.y - py) < gate);
              const ballLike = inGate.filter(
                (cnd) => cnd.area >= 0.2 * cnd.dia * cnd.dia && cnd.dia >= 0.45 * last.dia && cnd.dia <= 1.8 * last.dia + 4 * this.s,
              );
              for (const cnd of this.near ? ballLike : inGate) {
                const d = Math.hypot(cnd.x - px, cnd.y - py);
                // 공은 멈춘 자리에서 계속 멀어지고, 제자리에 머물지 않는다
                // (폰 바로 앞 공은 시선 방향으로 멀어져 꼭대기 근처에서 화면상 거의 멈춘다 — 공 반지름만큼은 봐 준다)
                if (Math.hypot(cnd.x - rest.u, cnd.y - rest.v) <= dLast - (this.near ? 0.5 * last.dia : 0)) continue;
                // (폰 바로 앞 공은 화면에서 거의 멈춘 듯 보일 수 있어 따지지 않는다 — 대신 크기가 이어지는 덩어리만 고른다)
                if (!this.near && Math.hypot(cnd.x - last.u, cnd.y - last.v) < Math.max(2 * this.s, 0.1 * bp)) continue;
                if (d < gate && d < pd) {
                  pd = d;
                  pick = cnd;
                }
              }
              if (pick) {
                chain.push({ t: H[k].t, u: pick.x, v: pick.y, dia: pick.dia, center: pick.center });
                miss = 0;
              } else miss++;
            }
            // 아직 이어지고 있는(마지막 점이 최근인) 사슬만, 8점 이상
            const lastT = H[H.length - 1].t;
            if (chain.length >= (this.setup.foresee ? 6 : 8) && lastT - chain[chain.length - 1].t < 0.05 && steadySpeed(chain, this.near)) {
              const far = Math.hypot(chain[chain.length - 1].u - rest.u, chain[chain.length - 1].v - rest.v);
              // 공 지름 4배 넘게 떠나야 — 공이 아주 크게 보이면(폰 바로 앞) 골대까지 거리의 40% 로 대신
              if (far < Math.min(4 * bp, 0.4 * this.goalDist)) continue;
              // 사슬 전체가 골대 쪽으로
              const ex = chain[chain.length - 1].u - chain[0].u;
              const ey = chain[chain.length - 1].v - chain[0].v;
              if ((ex * this.dir[0] + ey * this.dir[1]) / (Math.hypot(ex, ey) || 1) < this.cosCone) continue;
              if (!best || chain.length > best.length || (chain.length === best.length && chain[0].t < best[0].t)) best = chain;
            }
          }
        }
      }
    }
    return best;
  }

  private trackStep(c: Crop) {
    const last = this.pts[this.pts.length - 1];
    if (c.t <= last.t + 1e-6) return; // 사슬로 이미 들어간 프레임
    if (c.t - this.setup.tStart > 3.0) {
      this.mode = 'done';
      this.reason = '3초 경과';
      return;
    }
    const n = this.pts.length;
    if (this.setup.foresee) return this.waitStep(c);
    const [px, py] = polyPredict(n - this.acqAt < 6 ? this.pts.slice(-3) : this.pts, c.t);
    const a = this.pts[n - 2];
    const vpx = Math.hypot(last.u - a.u, last.v - a.v) / Math.max(1e-3, last.t - a.t);
    const rr = Math.max(14 * this.s, 0.3 * this.bp, 0.6 * vpx * this.dtFrame) + 6 * this.s * this.miss;
    if (px < c.ox - rr || py < c.oy - rr || px > c.ox + c.width + rr || py > c.oy + c.height + rr) {
      this.mode = 'done';
      this.reason = '화면(관심 영역) 밖으로 나감';
      return;
    }
    // 멀어진 공은 작아진다 — 최근에 잡힌 크기 기준으로도 본다 (폰 바로 앞 공은 골대 근처에서 멈췄을 때의 1/10 아래가 된다)
    const recent = this.pts.slice(-3).map((p) => p.dia).sort((x, y) => x - y)[Math.min(1, this.pts.length - 1)] ?? this.bp;
    const minDia = this.near ? Math.max(2, Math.min(0.12 * this.bp, 0.35 * recent)) : Math.max(2, 0.12 * this.bp);
    const blobs = blobsIn(c, this.buf[0], this.buf[6], px - rr - c.ox, py - rr - c.oy, px + rr - c.ox, py + rr - c.oy, this.minGray, this.bright, this.setup.chroma).filter(
      (b) => this.sizeOk(b) && b.dia >= minDia,
    );
    // 폰 바로 앞 공: 속이 찬 덩어리(가는 철망·나뭇가지 조각이 아님)이고 최근 공 크기와 비슷한 후보만 쓴다.
    // 펜스·나무 앞을 지날 때 화면이 조금만 흔들려도 작은 조각이 수십 개 생기는데, 예측 자리에서
    // 가장 가까운 조각을 고르면 엉뚱한 곳으로 새 나간다. 평소 거리 공은 예전 그대로 (rv:suite 회귀 확인).
    const ballLike = (b: Blob) => b.area >= 0.2 * b.dia * b.dia && b.dia >= 0.45 * recent && b.dia <= 1.8 * recent + 4 * this.s;
    const near = blobs.filter((b) => Math.hypot(b.x - px, b.y - py) <= rr);
    const good = near.filter(ballLike);
    const pool = this.near ? good : near;
    let pick: Blob | null = null;
    let pd = Infinity;
    for (const b of pool) {
      const d = Math.hypot(b.x - px, b.y - py);
      if (d < pd) {
        pd = d;
        pick = b;
      }
    }
    if (!pick) {
      this.miss++;
      if (this.miss > 6) {
        this.mode = 'done';
        this.reason = '공을 놓침';
      }
      return;
    }
    this.miss = 0;
    this.pts.push({ t: c.t, u: pick.x, v: pick.y, dia: pick.dia, center: ballCenter(c, this.buf[0], this.buf[6], pick, this.bright) ?? undefined });
  }

  /** 공이 가려질 수 있는 장면: 3D 궤적으로 내다본 자리에 온전히 보이는 둥근 공만 받는다 */
  private waitStep(c: Crop) {
    const last = this.pts[this.pts.length - 1];
    const at = this.setup.foresee!(this.pts, c.t);
    const gap = c.t - last.t;
    if (!at || gap > HIDDEN_MAX) {
      this.mode = 'done';
      this.reason = '공을 놓침';
      return;
    }
    // 오래 못 볼수록 내다본 자리가 흐려진다
    const rr = Math.max(8 * this.s, 0.35 * at.d) + 150 * this.s * gap;
    const [x0, y0] = [at.u - rr - at.d - c.ox, at.v - rr - at.d - c.oy];
    let pick: TrackPoint | null = null;
    let pd = rr;
    for (const b of blobsIn(c, this.buf[0], this.buf[6], x0, y0, x0 + 2 * (rr + at.d), y0 + 2 * (rr + at.d), this.minGray, this.bright, this.setup.chroma)) {
      const m = ballCenter(c, this.buf[0], this.buf[6], b, this.bright);
      if (!m || m[2] < (gap > 0.1 ? 0.35 : 0.4) * at.d || m[2] > 0.62 * at.d) continue;
      const d = Math.hypot(m[0] - at.u, m[1] - at.v);
      if (d < pd) {
        pd = d;
        pick = { t: c.t, u: b.x, v: b.y, dia: b.dia, center: m };
      }
    }
    if (pick) this.pts.push(pick);
  }

  /** 추적 끝: 자유 비행 구간만, 킥 직후 발과 겹친 점은 뺀 결과 */
  result(): TrackPoint[] {
    // 가려진 공을 기다린 추적은 점마다 이미 3D 궤적과 견줘 골랐다 (중간이 비어 있어 이웃 점과 견줄 수 없다)
    if (this.setup.foresee) return this.pts.filter((p) => p.center).map(centerOf);
    const { rest } = this.setup;
    const bp = this.bp;
    let pts = this.pts;
    // 킥 직후 0.2초 안에서 다리·몸과 붙어 크게 잡힌 점은 위치가 틀어져 있다 (첫 속도를 부풀린다)
    if (pts.length) {
      const t0 = pts[0].t;
      pts = pts.filter((p) => p.t - t0 > 0.2 || p.dia <= 1.4 * bp);
    }
    // 폰 바로 앞 공은 화면 속도가 급격히 줄어 짧은 2차 곡선으로는 매끄러운 점도 튀는 점처럼 보인다.
    // 그땐 여기서 빼지 않는다 (공다운 덩어리만 골랐고, 궤적 맞춤이 3D 로 다시 튀는 점을 걸러낸다)
    if (!this.near) pts = despike(wholeBall(pts), 8 * this.s);
    pts = flightPart(pts, 15, this.s);
    // 멈춘 자리에서 공 지름 2.5배 넘게 떨어진 뒤부터 (발과 겹친 구간 제외)
    //  (공이 아주 크게 보이면 골대까지 거리의 20% 로 대신 — 안 그러면 쓸 만한 점까지 잘린다)
    const off = Math.min(2.5 * bp, 0.2 * this.goalDist);
    while (pts.length > 12 && Math.hypot(pts[0].u - rest.u, pts[0].v - rest.v) < off) pts = pts.slice(1);
    return pts.slice(0, 150).map(centerOf);
  }
}

/** 공 윤곽 중심이 있으면 그것을 자리로 */
export const centerOf = (p: TrackPoint): TrackPoint => (p.center ? { ...p, u: p.center[0], v: p.center[1] } : p);

/**
 * 공이 온전히 보이는 점만. 차는 사람의 몸이나 크로스바에 일부 가리면 보이는 쪽으로 중심이 밀리고(3~10px),
 * 그런 점이 몇 개만 섞여도 속도가 바뀌거나 비행이 끊긴 것처럼 보인다.
 * 윤곽(ballCenter)이 둥글게 잡힌 점이 대부분일 때만 거른다 — 작거나 번진 영상에선 원래 윤곽이 잘 안 잡힌다.
 */
export function wholeBall(pts: TrackPoint[]): TrackPoint[] {
  const round = pts.filter((p) => p.center);
  if (round.length < 15 || round.length < 0.5 * pts.length) return pts;
  return round.filter((p, i) => {
    // 이웃한 점들의 반지름과 견준다 (멀어지며 천천히 작아진다)
    const near = round.slice(Math.max(0, i - 5), i + 6).map((q) => q.center![2]).sort((a, b) => a - b);
    const mid = near[Math.floor(near.length / 2)];
    return Math.abs(p.center![2] - mid) < Math.max(1, 0.2 * mid);
  });
}

/**
 * 튀는 점 빼기: 각 점을 앞뒤 3점씩(자기 제외)으로 맞춘 2차 곡선과 비교해 tol px 넘게 벗어나면 뺀다.
 * 킥 직후 공 조각·다리를 잘못 잡은 점이 첫 속도를 크게 틀어 놓기 때문에 맞추기 전에 걸러낸다.
 */
export function despike(pts: TrackPoint[], tol: number | ((p: TrackPoint) => number)): TrackPoint[] {
  if (pts.length < 7) return pts;
  const tolOf = typeof tol === 'number' ? () => tol : tol;
  // 튀는 점 하나가 이웃의 판정까지 흐리므로, 가장 크게 벗어난 것부터 하나씩 빼며 다시 본다
  let out = pts;
  for (let round = 0; round < 10; round++) {
    let worst = -1;
    let wd = 1;
    for (let i = 0; i < out.length; i++) {
      const nb: TrackPoint[] = [];
      // 앞뒤 4점씩. 양 끝 점은 한쪽 이웃만 있으므로 안쪽으로 넓혀 5점을 채운다 — 안 그러면 킥 순간 발과 겹친
      // 첫 점을 판정하지 못하고, 그 점에 끌린 곡선 때문에 멀쩡한 다음 점들을 대신 뺀다
      const lo = Math.max(0, Math.min(i - 4, out.length - 6));
      const hi = Math.min(out.length - 1, Math.max(i + 4, 5));
      for (let j = lo; j <= hi; j++) if (j !== i) nb.push(out[j]);
      if (nb.length < 5) continue;
      const [pu, pv] = polyAt(nb, out[i].t);
      const d = Math.hypot(pu - out[i].u, pv - out[i].v) / tolOf(out[i]);
      if (d > wd) {
        wd = d;
        worst = i;
      }
    }
    if (worst < 0) break;
    out = out.filter((_, i) => i !== worst);
  }
  return out;
}

/** 점들에 맞춘 2차 곡선의 t 에서의 값 */
function polyAt(a: TrackPoint[], t: number): [number, number] {
  const t0 = t;
  const fit = (vals: number[]) => {
    const A = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const b = [0, 0, 0];
    a.forEach((p, i) => {
      const x = p.t - t0;
      const pw = [1, x, x * x];
      for (let r = 0; r < 3; r++) {
        b[r] += pw[r] * vals[i];
        for (let c = 0; c < 3; c++) A[r][c] += pw[r] * pw[c];
      }
    });
    // 크라메르: 상수항만 필요 (t 에서의 값)
    const det = (M: number[][]) =>
      M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    const D = det(A);
    if (Math.abs(D) < 1e-18) return vals.reduce((s, v) => s + v, 0) / vals.length;
    const A0 = A.map((row, i) => [b[i], row[1], row[2]]);
    return det(A0) / D;
  };
  return [fit(a.map((p) => p.u)), fit(a.map((p) => p.v))];
}

/**
 * 저해상도(카톡으로 받은 720p 등) 영상에서 쓰는 잡음 허용 바닥값. 허용치는 해상도에 비례해 줄이는데(scale = 긴 변/1920),
 * 공 중심을 잡는 오차는 1~2px 아래로 줄지 않아 720p 에선 멀쩡한 점도 튄다고 보았다. 긴 변 1440 미만은 1440 처럼 본다.
 */
export const LOW_RES_FLOOR = 0.75;

/** 첫 바운드·골망·키퍼 접촉 전까지만: 화면 속도가 갑자기 바뀌는 첫 지점에서 자른다 */
export function flightPart(pts: TrackPoint[], minN = 15, scale = 1): TrackPoint[] {
  for (let k = minN; k < pts.length - 2; k++) {
    // 앞뒤 2점 간격으로 본 속도 — 한 칸 차이는 공이 작게 보일 때(저해상도·꼭대기 근처) 1~2px 흔들림만으로도
    // '갑자기 바뀜'처럼 보여 멀쩡한 비행을 꼭대기에서 잘랐다
    const m = k + 2 < pts.length ? 2 : 1;
    const a = pts[k - m];
    const c = pts[k + m];
    const d0 = Math.max(1e-3, pts[k].t - a.t);
    const d1 = Math.max(1e-3, c.t - pts[k].t);
    const v1x = (pts[k].u - a.u) / d0;
    const v1y = (pts[k].v - a.v) / d0;
    const v2x = (c.u - pts[k].u) / d1;
    const v2y = (c.v - pts[k].v) / d1;
    const dv = Math.hypot(v2x - v1x, v2y - v1y);
    if (dv > 0.8 * Math.hypot(v1x, v1y) + 120 * Math.max(scale, LOW_RES_FLOOR)) return pts.slice(0, k + 1);
    if (pts[k].t - pts[0].t > 2.0) return pts.slice(0, k + 1);
  }
  return pts;
}

