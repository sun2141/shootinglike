/**
 * 손에 든 폰의 흔들림 없애기 — 모든 장면을 기준 장면(공·골대를 찍은 장면)에서 본 그림으로 돌려놓는다.
 *
 * 폰을 들고 찍을 때의 흔들림은 거의 회전이다. 회전하면 화면 가장자리는 가운데보다 훨씬 많이 움직이므로(화각 끝에서 약 1.5배)
 * 화면을 통째로 옮기는 평행이동으로는 골대 근처에서 10px 넘게 어긋난다. 여기서는 좌우·위아래·기울기 세 회전각을
 * 화면 전체의 밝기 무늬로 맞춘다. 차는 사람·공처럼 따로 움직이는 것은 어긋남이 커서 저절로 빠진다.
 *
 * 폰 바로 앞 땅은 폰이 몇 cm 만 움직여도 밀리므로, 골대와 그 뒤(먼 곳) 무늬만 쓴다.
 */
import type { FrameAccess, FrameSource, ScanStats } from './analyze';
import { rodrigues, type Mat3 } from './camera';
import type { GrayImage } from './track';

/** 가장 작은 단계의 가로 크기 (px) — 여기까지 반씩 줄인다 */
const MIN_W = 100;
/** 단계마다 쓰는 점 수 */
const POINTS = 6000;
/** 이보다 덜 같으면 맞추지 못한 장면으로 본다 */
const MATCH_MIN = 0.8;
/** 어긋남이 이 밝기 아래면 맞은 점으로 본다 (퍼짐이 작아도) */
const MIN_SIGMA = 3;

export interface Pose {
  /** 기준 장면의 광선 → 이 장면의 광선 */
  R: Mat3;
  /** 돌려놓은 그림이 기준 장면과 얼마나 같은 무늬인지 (상관, 1 = 똑같음) */
  match: number;
}

const IDENT: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

const mul = (a: Mat3, b: Mat3): Mat3 => {
  const o = new Array(9).fill(0) as Mat3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return o;
};

/** RGBA → 절반 크기 명도 */
function halfGray(d: ArrayLike<number>, W: number, H: number): GrayImage {
  const w = W >> 1;
  const h = H >> 1;
  const g = new Float32Array(w * h);
  for (let y = 0, o = 0; y < h; y++) {
    let a = y * 2 * W * 4;
    let b = a + W * 4;
    for (let x = 0; x < w; x++, a += 8, b += 8, o++) {
      g[o] =
        0.07475 * (d[a] + d[a + 4] + d[b] + d[b + 4]) +
        0.14675 * (d[a + 1] + d[a + 5] + d[b + 1] + d[b + 5]) +
        0.0285 * (d[a + 2] + d[a + 6] + d[b + 2] + d[b + 6]);
    }
  }
  return { data: g, width: w, height: h };
}

function halve(m: GrayImage): GrayImage {
  const w = m.width >> 1;
  const h = m.height >> 1;
  const g = new Float32Array(w * h);
  for (let y = 0, o = 0; y < h; y++) {
    let a = y * 2 * m.width;
    for (let x = 0; x < w; x++, a += 2, o++) g[o] = 0.25 * (m.data[a] + m.data[a + 1] + m.data[a + m.width] + m.data[a + m.width + 1]);
  }
  return { data: g, width: w, height: h };
}

function pyramid(d: ArrayLike<number>, W: number, H: number): GrayImage[] {
  const out = [halfGray(d, W, H)];
  while (out[out.length - 1].width / 2 >= MIN_W) out.push(halve(out[out.length - 1]));
  return out;
}

/** 한 단계에서 맞춰 볼 점들: 기준 장면의 밝기와, 회전각 하나가 바뀔 때 밝기가 얼마나 바뀌는지 */
interface Level {
  n: number;
  /** 광선 (x, y, 1) */
  x: Float32Array;
  y: Float32Array;
  val: Float32Array;
  J: Float32Array;
  f: number;
  cx: number;
  cy: number;
}

function buildLevel(m: GrayImage, f: number, vMax: number): Level {
  const { data, width: w, height: h } = m;
  const cx = w / 2 - 0.5;
  const cy = h / 2 - 0.5;
  // 무늬가 한곳(나무 등)에만 몰리지 않게 화면을 칸으로 나눠 칸마다 뚜렷한 점을 고른다
  const cols = 16;
  const rows = 9;
  const cell: { i: number; g: number }[][] = Array.from({ length: cols * rows }, () => []);
  const yEnd = Math.min(h - 2, Math.floor(vMax));
  for (let y = 2; y < yEnd; y++)
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const g = Math.hypot(data[i + 1] - data[i - 1], data[i + w] - data[i - w]) / 2;
      if (g > 2) cell[Math.floor((y / yEnd) * rows) * cols + Math.floor((x / w) * cols)].push({ i, g });
    }
  const per = Math.ceil(POINTS / (cols * rows));
  const idx: number[] = [];
  for (const c of cell) {
    // 칸 안 점이 많으면 뚜렷한 쪽에서 고르게 (한 줄로 이어진 가장자리만 고르지 않게 상위 4배수 중 하나씩)
    c.sort((a, b) => b.g - a.g);
    const top = c.slice(0, per * 4);
    const st = Math.max(1, top.length / per);
    for (let k = 0; k < top.length; k += st) idx.push(top[Math.floor(k)].i);
  }
  const n = idx.length;
  const L: Level = { n, x: new Float32Array(n), y: new Float32Array(n), val: new Float32Array(n), J: new Float32Array(3 * n), f, cx, cy };
  idx.forEach((i, k) => {
    const X = ((i % w) - cx) / f;
    const Y = (Math.floor(i / w) - cy) / f;
    const gx = ((data[i + 1] - data[i - 1]) / 2) * f;
    const gy = ((data[i + w] - data[i - w]) / 2) * f;
    L.x[k] = X;
    L.y[k] = Y;
    L.val[k] = data[i];
    // 화면 이동 = (wy − wz·Y − X(wx·Y − wy·X), wz·X − wx − Y(wx·Y − wy·X))
    L.J[3 * k] = -gx * X * Y - gy * (1 + Y * Y);
    L.J[3 * k + 1] = gx * (1 + X * X) + gy * X * Y;
    L.J[3 * k + 2] = -gx * Y + gy * X;
  });
  return L;
}

/** 대칭 5×5 선형식 (가우스 소거). 풀리지 않으면 null */
function solve5(A: Float64Array, b: Float64Array): number[] | null {
  const n = 5;
  const M = Array.from({ length: n }, (_, i) => [...A.slice(i * n, i * n + n), b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-9) return null;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** 기준 장면의 k 번째 점이 회전 R 인 장면 m 에서 보이는 밝기 (화면 밖이면 NaN) */
function sample(m: GrayImage, L: Level, R: Mat3, k: number): number {
  const { data, width: w, height: h } = m;
  const X = L.x[k];
  const Y = L.y[k];
  const z = R[6] * X + R[7] * Y + R[8];
  const u = (L.f * (R[0] * X + R[1] * Y + R[2])) / z + L.cx;
  const v = (L.f * (R[3] * X + R[4] * Y + R[5])) / z + L.cy;
  if (!(u >= 0 && v >= 0 && u < w - 1 && v < h - 1)) return NaN;
  const x0 = u | 0;
  const y0 = v | 0;
  const a = u - x0;
  const b = v - y0;
  const i = y0 * w + x0;
  return (data[i] * (1 - a) + data[i + 1] * a) * (1 - b) + (data[i + w] * (1 - a) + data[i + w + 1] * a) * b;
}

/** 기준 장면 하나에 대해 다른 장면의 회전을 찾는다 */
export class RotationFinder {
  private readonly levels: Level[];

  /**
   * f: 초점거리 (처리 해상도 px). vMax: 이 화면 높이(px)보다 아래(폰 가까운 땅)는 쓰지 않는다
   */
  constructor(rgba: ArrayLike<number>, private readonly W: number, private readonly H: number, readonly f: number, vMax: number) {
    this.levels = pyramid(rgba, W, H).map((m) => buildLevel(m, (f * m.width) / W, (vMax * m.width) / W));
  }

  /** guess: 바로 앞 장면의 회전 */
  find(rgba: ArrayLike<number>, guess: Mat3): Pose {
    const pyr = pyramid(rgba, this.W, this.H);
    let best = this.refine(pyr, guess);
    // 갑자기 크게 움직였으면 앞 장면에서 시작해 못 맞출 수 있다 — 안 움직인 것에서도 시작해 본다
    if (best.match < MATCH_MIN && guess !== IDENT) {
      const b = this.refine(pyr, IDENT);
      if (b.match > best.match) best = b;
    }
    return best;
  }

  private refine(pyr: GrayImage[], start: Mat3): Pose {
    let R = start;
    let gain = 1;
    let bias = 0;
    const last = this.levels.length - 1;
    for (let l = last; l >= 0; l--) {
      const L = this.levels[l];
      if (L.n < 50) continue;
      const res = new Float32Array(L.n);
      const iters = l === last ? 15 : l === 0 ? 5 : 8;
      for (let it = 0; it < iters; it++) {
        // 1) 지금 회전으로 옮겨 밝기를 읽는다
        const abs: number[] = [];
        for (let k = 0; k < L.n; k++) {
          const c = sample(pyr[l], L, R, k);
          res[k] = c - gain * L.val[k] - bias;
          if (k % 4 === 0 && !Number.isNaN(c)) abs.push(Math.abs(res[k]));
        }
        if (abs.length < 30) break;
        abs.sort((p, q) => p - q);
        const cut = 4.7 * Math.max(MIN_SIGMA, 1.48 * abs[abs.length >> 1]);
        // 2) 많이 어긋난 점(따로 움직이는 것)을 줄여 회전 3 + 밝기 2 를 고친다
        const A = new Float64Array(25);
        const B = new Float64Array(5);
        const j = [0, 0, 0, 0, 1];
        for (let k = 0; k < L.n; k++) {
          const r = res[k];
          if (Number.isNaN(r)) continue;
          const q = r / cut;
          if (q <= -1 || q >= 1) continue;
          const wt = (1 - q * q) ** 2;
          j[0] = gain * L.J[3 * k];
          j[1] = gain * L.J[3 * k + 1];
          j[2] = gain * L.J[3 * k + 2];
          j[3] = L.val[k];
          for (let p = 0; p < 5; p++) {
            B[p] += wt * j[p] * r;
            for (let s = p; s < 5; s++) A[p * 5 + s] += wt * j[p] * j[s];
          }
        }
        for (let p = 0; p < 5; p++) for (let s = 0; s < p; s++) A[p * 5 + s] = A[s * 5 + p];
        const d = solve5(A, B);
        if (!d) break;
        R = mul(R, rodrigues([-d[0], -d[1], -d[2]]));
        gain = Math.max(0.5, Math.min(2, gain + d[3]));
        bias += d[4];
        if (Math.hypot(d[0], d[1], d[2]) * L.f < 0.01) break;
      }
    }
    return { R, match: this.match(pyr, R) };
  }

  /** 잔무늬(철망·나뭇잎)는 압축·흐림으로 장면마다 달라지므로 줄인 그림(가로 200~400px)에서 견준다 */
  private match(pyr: GrayImage[], R: Mat3): number {
    const l = Math.max(0, this.levels.length - 2);
    const L = this.levels[l];
    let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let k = 0; k < L.n; k++) {
      const a = L.val[k];
      const b = sample(pyr[l], L, R, k);
      if (Number.isNaN(b)) continue;
      n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
    }
    // 겹치는 데가 절반이 안 되면 맞았다고 볼 수 없다
    if (n < 0.5 * L.n) return 0;
    return (n * sab - sa * sb) / Math.sqrt(Math.max(1e-9, (n * saa - sa * sa) * (n * sbb - sb * sb)));
  }
}

/** 흔들린 영상을 기준 장면에서 본 그림으로 바꿔 넘겨주는 프레임 공급 */
export class SteadySource implements FrameSource {
  readonly width: number;
  readonly height: number;
  readonly duration: number;
  private readonly poses = new Map<number, Pose>();
  private prev: Pose = { R: IDENT, match: 1 };

  private constructor(private readonly src: FrameSource, private readonly finder: RotationFinder) {
    this.width = src.width;
    this.height = src.height;
    this.duration = src.duration;
  }

  static async create(src: FrameSource, tRef: number, f: number, vMax: number): Promise<SteadySource | null> {
    let finder: RotationFinder | null = null;
    await src.scan(tRef, tRef, 'full', (fr) => {
      finder ??= new RotationFinder(fr.region(0, 0, src.width, src.height), src.width, src.height, f, vMax);
    });
    return finder && new SteadySource(src, finder);
  }

  /** 기준 장면의 점이 t 에 가장 가까운 장면에서 어디에 보이는지 */
  toFrame(p: [number, number], t: number): [number, number] {
    return this.map(this.near(t)?.R ?? IDENT, p);
  }

  /** t0~t1 에서 화면이 가장 많이 움직인 양 (px)과, 무늬를 제대로 맞추지 못한 장면의 비율 */
  motion(t0: number, t1: number): { px: number; lost: number } {
    let px = 0;
    let lost = 0;
    let n = 0;
    const c: [number, number] = [this.width / 2, this.height / 2];
    for (const [k, p] of this.poses) {
      if (k / 1e4 < t0 || k / 1e4 > t1) continue;
      const q = this.map(p.R, c);
      px = Math.max(px, Math.hypot(q[0] - c[0], q[1] - c[1]));
      if (p.match < MATCH_MIN) lost++;
      n++;
    }
    return { px, lost: n ? lost / n : 0 };
  }

  private near(t: number): Pose | null {
    let best: Pose | null = null;
    let bd = Infinity;
    for (const [k, p] of this.poses) {
      const d = Math.abs(k / 1e4 - t);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  private map(R: Mat3, p: [number, number]): [number, number] {
    const f = this.finder.f;
    const x = (p[0] - this.width / 2) / f;
    const y = (p[1] - this.height / 2) / f;
    const z = R[6] * x + R[7] * y + R[8];
    return [(f * (R[0] * x + R[1] * y + R[2])) / z + this.width / 2, (f * (R[3] * x + R[4] * y + R[5])) / z + this.height / 2];
  }

  async scan(
    t0: number,
    t1: number,
    quality: 'fast' | 'full' | 'slow' | 'exact',
    cb: (f: FrameAccess) => void | boolean,
    onProgress?: (p: number) => void,
  ): Promise<ScanStats> {
    // 앞 장면에서 이어 찾는다. 새로 읽기 시작하는 곳에서 가장 가까운(이미 아는) 장면부터
    this.prev = this.near(t0) ?? this.prev;
    return this.src.scan(t0, t1, quality, (f) => cb(this.steady(f)), onProgress);
  }

  private steady(fr: FrameAccess): FrameAccess {
    const { width: W, height: H } = this;
    const full = fr.region(0, 0, W, H);
    const key = Math.round(fr.t * 1e4);
    let pose = this.poses.get(key);
    if (!pose) {
      pose = this.finder.find(full, this.prev.R);
      this.poses.set(key, pose);
    }
    if (pose.match >= MATCH_MIN) this.prev = pose;
    const R = pose.R;
    const f = this.finder.f;
    // 기준 장면 화면 점 → 이 장면 화면 점 (x 를 하나 늘리면 분자·분모가 일정하게 늘어난다). 화면 좌표는 칸 가운데 기준
    const h = [
      R[0], R[1], f * R[2],
      R[3], R[4], f * R[5],
      R[6] / f, R[7] / f, R[8],
    ];
    const cx = W / 2 - 0.5;
    const cy = H / 2 - 0.5;
    let thumb: GrayImage | null = null;
    return {
      t: fr.t,
      region: (x0, y0, w, hh) => {
        const o = new Uint8ClampedArray(w * hh * 4);
        for (let y = 0, k = 0; y < hh; y++) {
          const Y = y + y0 - cy;
          let nx = h[0] * (x0 - cx) + h[1] * Y + h[2];
          let ny = h[3] * (x0 - cx) + h[4] * Y + h[5];
          let nz = h[6] * (x0 - cx) + h[7] * Y + h[8];
          for (let x = 0; x < w; x++, k += 4, nx += h[0], ny += h[3], nz += h[6]) {
            const u = nx / nz + cx;
            const v = ny / nz + cy;
            if (!(u >= 0 && v >= 0 && u < W - 1 && v < H - 1)) continue;
            const ui = u | 0;
            const vi = v | 0;
            const a = u - ui;
            const b = v - vi;
            const i = (vi * W + ui) * 4;
            const j = i + W * 4;
            const w0 = (1 - a) * (1 - b);
            const w1 = a * (1 - b);
            const w2 = (1 - a) * b;
            const w3 = a * b;
            o[k] = full[i] * w0 + full[i + 4] * w1 + full[j] * w2 + full[j + 4] * w3;
            o[k + 1] = full[i + 1] * w0 + full[i + 5] * w1 + full[j + 1] * w2 + full[j + 5] * w3;
            o[k + 2] = full[i + 2] * w0 + full[i + 6] * w1 + full[j + 2] * w2 + full[j + 6] * w3;
            o[k + 3] = 255;
          }
        }
        return o;
      },
      thumb: () => {
        if (thumb) return thumb;
        const src = fr.thumb();
        const k = W / src.width;
        const g = new Float32Array(src.width * src.height);
        for (let y = 0, o = 0; y < src.height; y++)
          for (let x = 0; x < src.width; x++, o++) {
            const X = (x + 0.5) * k - 0.5 - cx;
            const Y = (y + 0.5) * k - 0.5 - cy;
            const nz = h[6] * X + h[7] * Y + h[8];
            const u = Math.max(0, Math.min(src.width - 1.001, ((h[0] * X + h[1] * Y + h[2]) / nz + cx + 0.5) / k - 0.5));
            const v = Math.max(0, Math.min(src.height - 1.001, ((h[3] * X + h[4] * Y + h[5]) / nz + cy + 0.5) / k - 0.5));
            const ui = u | 0;
            const vi = v | 0;
            const a = u - ui;
            const b = v - vi;
            const i = vi * src.width + ui;
            g[o] = (src.data[i] * (1 - a) + src.data[i + 1] * a) * (1 - b) + (src.data[i + src.width] * (1 - a) + src.data[i + src.width + 1] * a) * b;
          }
        thumb = { data: g, width: src.width, height: src.height };
        return thumb;
      },
    };
  }
}
