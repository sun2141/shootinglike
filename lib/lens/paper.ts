/**
 * A4 종이 찾기 — 한 장면에서 흰 종이의 네 모서리를 1px 아래 정밀도로 잡는다 (렌즈 화각 재기용).
 *
 * 1) 작은 그림(긴 변 480)에서 밝기 문턱을 여러 개 바꿔 가며 '흰 덩어리'를 떼고, 네모에 가장 가까운 것을 고른다
 * 2) 원래 해상도에서 네 변을 따라 밝기가 꺾이는 곳을 찾아 직선을 맞추고, 직선끼리 만나는 점을 모서리로 쓴다
 */
export type Px = [number, number];

/** 흰 종이는 세 색이 모두 밝다 → 가장 어두운 색 값으로 보면 색 있는 바닥이 어두워진다 */
function whiteness(rgba: ArrayLike<number>, n: number): Float32Array {
  const g = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = Math.min(rgba[j], rgba[j + 1], rgba[j + 2]);
  return g;
}

function shrink(g: Float32Array, W: number, H: number, k: number): { g: Float32Array; w: number; h: number } {
  const w = Math.floor(W / k);
  const h = Math.floor(H / k);
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) s += g[(y * k + b) * W + x * k + a];
      o[y * w + x] = s / (k * k);
    }
  return { g: o, w, h };
}

const cross = (o: Px, a: Px, b: Px) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

export function polyArea(p: Px[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    s += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return Math.abs(s) / 2;
}

function hull(pts: Px[]): Px[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (src: Px[]) => {
    const h: Px[] = [];
    for (const q of src) {
      while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half(p.reverse())];
}

/** 볼록 껍질에서 넓이를 가장 적게 잃는 꼭짓점부터 빼서 네 점만 남긴다 */
function toQuad(h: Px[]): Px[] | null {
  const p = [...h];
  while (p.length > 4) {
    let bi = 0;
    let best = Infinity;
    for (let i = 0; i < p.length; i++) {
      const a = Math.abs(cross(p[(i + p.length - 1) % p.length], p[i], p[(i + 1) % p.length]));
      if (a < best) {
        best = a;
        bi = i;
      }
    }
    p.splice(bi, 1);
  }
  return p.length === 4 ? p : null;
}

/** 문턱 하나에서 가장 네모다운 흰 덩어리 */
function quadAt(g: Float32Array, w: number, h: number, th: number): { quad: Px[]; area: number } | null {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  let best: { quad: Px[]; area: number } | null = null;
  for (let i0 = 0; i0 < g.length; i0++) {
    if (seen[i0] || g[i0] < th) continue;
    let area = 0;
    let border = false;
    const lo = new Int32Array(h).fill(w);
    const hi = new Int32Array(h).fill(-1);
    seen[i0] = 1;
    stack.push(i0);
    while (stack.length) {
      const i = stack.pop() as number;
      const x = i % w;
      const y = (i - x) / w;
      area++;
      if (x < lo[y]) lo[y] = x;
      if (x > hi[y]) hi[y] = x;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && !seen[j] && g[j] >= th) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (border || area < 0.03 * w * h || area > 0.8 * w * h) continue;
    const pts: Px[] = [];
    for (let y = 0; y < h; y++) if (hi[y] >= 0) pts.push([lo[y], y], [hi[y] + 1, y], [lo[y], y + 1], [hi[y] + 1, y + 1]);
    const quad = toQuad(hull(pts));
    if (!quad) continue;
    const qa = polyArea(quad);
    // 네모가 아니면(손·그림자·다른 물건과 붙음) 넓이가 안 맞는다
    if (area / qa < 0.93 || area / qa > 1.06) continue;
    if (!best || area > best.area) best = { quad, area };
  }
  return best;
}

function bilinear(g: Float32Array, W: number, H: number, x: number, y: number): number {
  const xx = Math.max(0, Math.min(W - 1.001, x - 0.5));
  const yy = Math.max(0, Math.min(H - 1.001, y - 0.5));
  const x0 = Math.floor(xx);
  const y0 = Math.floor(yy);
  const a = xx - x0;
  const b = yy - y0;
  const i = y0 * W + x0;
  return (g[i] * (1 - a) + g[i + 1] * a) * (1 - b) + (g[i + W] * (1 - a) + g[i + W + 1] * a) * b;
}

/** 점들에 직선 맞추기 (멀리 떨어진 점은 빼고 두 번) → [점, 방향, 남은 오차] */
function fitLine(pts: Px[]): { c: Px; d: Px; rms: number; n: number } | null {
  let use = pts;
  for (let k = 0; k < 4; k++) {
    if (use.length < 8) return null;
    const mx = use.reduce((s, p) => s + p[0], 0) / use.length;
    const my = use.reduce((s, p) => s + p[1], 0) / use.length;
    let xx = 0;
    let yy = 0;
    let xy = 0;
    for (const [x, y] of use) {
      xx += (x - mx) ** 2;
      yy += (y - my) ** 2;
      xy += (x - mx) * (y - my);
    }
    const th = 0.5 * Math.atan2(2 * xy, xx - yy);
    const d: Px = [Math.cos(th), Math.sin(th)];
    const off = (p: Px) => Math.abs((p[0] - mx) * -d[1] + (p[1] - my) * d[0]);
    const rms = Math.sqrt(use.reduce((s, p) => s + off(p) ** 2, 0) / use.length);
    if (k === 3) return { c: [mx, my], d, rms, n: use.length };
    const med = pts.map(off).sort((a, b) => a - b)[Math.floor(pts.length / 2)];
    use = pts.filter((p) => off(p) <= Math.max(0.6, 2.5 * med));
  }
  return null;
}

export interface Paper {
  /** 네 모서리 (화면에서 시계 방향, 받은 그림의 px. 왼쪽 위가 0,0) */
  corners: Px[];
  /** 변이 얼마나 곧은가 (px) — 구겨지거나 흔들린 장면은 커진다 */
  edgePx: number;
  /** 화면에서 차지하는 넓이 비율 */
  area: number;
}

export function findPaper(rgba: ArrayLike<number>, W: number, H: number): Paper | null {
  const g = whiteness(rgba, W * H);
  const k = Math.max(1, Math.round(Math.max(W, H) / 480));
  const s = shrink(g, W, H, k);
  const sorted = Float32Array.from(s.g).sort();
  const top = sorted[Math.floor(sorted.length * 0.995)];
  const low = sorted[Math.floor(sorted.length * 0.1)];
  if (top - low < 35) return null; // 종이와 바닥이 구별되지 않음
  // 문턱마다 나온 네모 가운데, 이웃 문턱에서도 거의 같은 크기로 나오는(경계가 또렷한) 가장 큰 것
  const found: { quad: Px[]; area: number }[] = [];
  for (let i = 1; i <= 11; i++) {
    const q = quadAt(s.g, s.w, s.h, low + ((top - low) * i) / 12);
    if (q) found.push(q);
  }
  let pick: { quad: Px[]; area: number } | null = null;
  let votes = 0;
  for (const f of found) {
    const v = found.filter((o) => Math.abs(o.area / f.area - 1) < 0.06).length;
    if (v > votes || (v === votes && pick && f.area > pick.area)) {
      votes = v;
      pick = f;
    }
  }
  if (!pick || votes < 2) return null;

  let quad = pick.quad.map((p) => [p[0] * k, p[1] * k] as Px);
  // 시계 방향으로 (화면 좌표는 y 가 아래)
  const signed = quad.reduce((a, p, i) => a + p[0] * quad[(i + 1) % 4][1] - quad[(i + 1) % 4][0] * p[1], 0);
  if (signed < 0) quad = quad.reverse();
  let edgePx = 0;
  for (let pass = 0; pass < 2; pass++) {
    const R = pass === 0 ? 2.5 * k : 1.5 * k + 2;
    const lines = [];
    for (let e = 0; e < 4; e++) {
      const a = quad[e];
      const b = quad[(e + 1) % 4];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 24 * k * 0.5) return null;
      const d: Px = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const nrm: Px = [d[1], -d[0]]; // 바깥쪽
      const pts: Px[] = [];
      const M = 60;
      for (let m = 0; m < M; m++) {
        const u = 0.07 + (0.86 * m) / (M - 1);
        const px = a[0] + (b[0] - a[0]) * u;
        const py = a[1] + (b[1] - a[1]) * u;
        // 안(밝음) → 밖(어두움) 으로 가장 급하게 어두워지는 자리
        const prof: number[] = [];
        for (let r = -R - 1; r <= R + 1; r += 0.5) prof.push(bilinear(g, W, H, px + nrm[0] * r, py + nrm[1] * r));
        const grad: number[] = [];
        for (let i = 2; i < prof.length - 2; i++) grad.push(prof[i - 2] + prof[i - 1] - prof[i + 1] - prof[i + 2]);
        let bi = 0;
        for (let i = 1; i < grad.length; i++) if (grad[i] > grad[bi]) bi = i;
        if (grad[bi] < 24 || bi === 0 || bi === grad.length - 1) continue;
        const q = grad[bi - 1] - 2 * grad[bi] + grad[bi + 1];
        const sub = q < 0 ? (0.5 * (grad[bi - 1] - grad[bi + 1])) / q : 0;
        const r = -R - 1 + (bi + 2 + sub) * 0.5;
        pts.push([px + nrm[0] * r, py + nrm[1] * r]);
      }
      const l = fitLine(pts);
      if (!l || l.n < M * 0.5) return null;
      lines.push(l);
    }
    const next: Px[] = [];
    for (let e = 0; e < 4; e++) {
      const p = lines[(e + 3) % 4];
      const q = lines[e];
      const den = p.d[0] * q.d[1] - p.d[1] * q.d[0];
      if (Math.abs(den) < 0.08) return null;
      const t = ((q.c[0] - p.c[0]) * q.d[1] - (q.c[1] - p.c[1]) * q.d[0]) / den;
      next.push([p.c[0] + p.d[0] * t, p.c[1] + p.d[1] * t]);
    }
    quad = next;
    edgePx = Math.max(...lines.map((l) => l.rms));
  }
  if (quad.some((p) => p[0] < 1 || p[1] < 1 || p[0] > W - 1 || p[1] > H - 1)) return null;
  if (edgePx > (1.6 * Math.max(W, H)) / 1920 + 0.4) return null;
  return { corners: quad, edgePx, area: polyArea(quad) / (W * H) };
}
