/**
 * 골대 자동 찾기 (앱 안, 한 장면) — scripts/refauto/detect.py 의 goal() · goal_partial() 을 그대로 옮긴 것.
 * OpenCV 없이 RGBA 픽셀만으로 돈다. 영상은 서버로 보내지 않는다.
 *
 *   detectGoal(rgba, W, H) → 찍기 화면과 같은 모양 { pts, modes } (골대 네 차례) 또는 null
 *
 * 흰 기둥·크로스바가 잔디 위에 서 있는 일반 골대를 찾는다. 못 찾으면 null → 사용자가 손으로 찍는다.
 * 숫자(문턱값)는 detect.py 와 같게 둔다 — 한쪽을 고치면 다른 쪽도 고친다.
 * 2026-12-26 에 앱에만 더한 것(detect.py 에는 아직 없음): solidInside, barRunsPast, thinOnly, 저녁 화면은 밝게 늘린 것만 보기.
 */
import type { GoalMode, Pt } from './goal-taps';

type Mask = Uint8Array;
/** 연결 성분 하나: x, y, w, h (detect.py 의 stats[:4]) */
type Box = [number, number, number, number];

/* ── 색 ── */
function hsvMasks(rgba: Uint8ClampedArray, W: number, H: number) {
  const n = W * H;
  const white = new Uint8Array(n);
  const grass = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = rgba[j];
    const g = rgba[j + 1];
    const b = rgba[j + 2];
    const v = r > g ? (r > b ? r : b) : g > b ? g : b;
    const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
    const d = v - mn;
    // OpenCV 처럼 정수로 반올림한 S·H 로 비교한다 (문턱값 경계에서 결과가 같도록)
    const s = v === 0 ? 0 : Math.round((255 * d) / v);
    if (v > 165 && s < 60) white[i] = 1;
    if (s > 35 && d > 0) {
      // OpenCV 8비트 H (0~180)
      let h: number;
      if (v === r) h = (60 * (g - b)) / d;
      else if (v === g) h = 120 + (60 * (b - r)) / d;
      else h = 240 + (60 * (r - g)) / d;
      if (h < 0) h += 360;
      h = Math.round(h / 2);
      if (h > 30 && h < 95) grass[i] = 1;
    }
  }
  return { white, grass };
}

/* ── 모폴로지 (직사각형 커널, 이진) ── */
/** 한 방향 최소/최대 거르기. erode: 창 안이 모두 1 (밖은 1로 침), dilate: 창 안에 1 하나라도 (밖은 0) */
function pass1d(src: Mask, W: number, H: number, k: number, horiz: boolean, erode: boolean): Mask {
  if (k <= 1) return src.slice();
  const out = new Uint8Array(W * H);
  const a = Math.floor(k / 2);
  const len = horiz ? W : H;
  const lines = horiz ? H : W;
  const pre = new Int32Array(len + 1);
  for (let l = 0; l < lines; l++) {
    const at = (t: number) => (horiz ? l * W + t : t * W + l);
    for (let t = 0; t < len; t++) pre[t + 1] = pre[t] + src[at(t)];
    for (let t = 0; t < len; t++) {
      const lo = t - a;
      const hi = lo + k; // [lo, hi)
      const clo = Math.max(0, lo);
      const chi = Math.min(len, hi);
      const ones = pre[chi] - pre[clo];
      if (erode) {
        const outside = clo - lo + (hi - chi);
        if (ones + outside === k) out[at(t)] = 1;
      } else if (ones > 0) out[at(t)] = 1;
    }
  }
  return out;
}
function morph(src: Mask, W: number, H: number, kw: number, kh: number, erode: boolean): Mask {
  return pass1d(pass1d(src, W, H, kw, true, erode), W, H, kh, false, erode);
}
const openMask = (m: Mask, W: number, H: number, kw: number, kh: number) => morph(morph(m, W, H, kw, kh, true), W, H, kw, kh, false);
const closeMask = (m: Mask, W: number, H: number, kw: number, kh: number) => morph(morph(m, W, H, kw, kh, false), W, H, kw, kh, true);

/* ── 연결 성분 (8방향) ── */
function components(m: Mask, W: number, H: number): { labels: Int32Array; stats: { box: Box; area: number }[] } {
  const labels = new Int32Array(W * H);
  const stats: { box: Box; area: number }[] = [{ box: [0, 0, 0, 0], area: 0 }];
  const stack = new Int32Array(W * H);
  let next = 1;
  for (let s = 0; s < W * H; s++) {
    if (!m[s] || labels[s]) continue;
    let x0 = W;
    let y0 = H;
    let x1 = -1;
    let y1 = -1;
    let area = 0;
    let sp = 0;
    stack[sp++] = s;
    labels[s] = next;
    while (sp) {
      const p = stack[--sp];
      const x = p % W;
      const y = (p - x) / W;
      area++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          const q = yy * W + xx;
          if (m[q] && !labels[q]) {
            labels[q] = next;
            stack[sp++] = q;
          }
        }
      }
    }
    stats.push({ box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1], area });
    next++;
  }
  return { labels, stats };
}

/* ── 작은 수학 ── */
/** 1차 최소제곱: y = a·x + b → [a, b] (np.polyfit(x, y, 1)) */
function fit1(xs: ArrayLike<number>, ys: ArrayLike<number>): [number, number] | null {
  const n = xs.length;
  if (n < 2) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  if (sxx === 0) return null;
  const a = sxy / sxx;
  return [a, my - a * mx];
}
const pv = (c: [number, number], x: number) => c[0] * x + c[1];
const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
/** 연속 구간으로 나누기 (np.split(col, where(diff>1)+1)) */
function runsOf(idx: number[]): number[][] {
  const out: number[][] = [];
  for (const i of idx) {
    const last = out[out.length - 1];
    if (last && i - last[last.length - 1] <= 1) last.push(i);
    else out.push([i]);
  }
  return out;
}
function longestRun(flags: boolean[]): number {
  let best = 0;
  let run = 0;
  for (const f of flags) {
    run = f ? run + 1 : 0;
    if (run > best) best = run;
  }
  return best;
}

/** 마스크 한 열 [y0, y1) 의 1 위치 (y0 기준) */
function colHits(m: Mask, W: number, H: number, x: number, y0: number, y1: number): number[] {
  const out: number[] = [];
  const a = Math.max(0, y0);
  const b = Math.min(H, y1);
  if (x < 0 || x >= W) return out;
  for (let y = a; y < b; y++) if (m[y * W + x]) out.push(y - a);
  return out;
}
/** wm[max(0,y-5):y+6, x].any() */
function anyNear(m: Mask, W: number, H: number, x: number, y: number, up = 5): boolean {
  if (x < 0 || x >= W) return false;
  const a = Math.max(0, y - up);
  const b = Math.min(H, y + 6);
  for (let yy = a; yy < b; yy++) if (m[yy * W + x]) return true;
  return false;
}
/** 창 [y0,y1)×[x0,x1) 의 평균 (비면 0) */
function winMean(m: Mask, W: number, H: number, x0: number, x1: number, y0: number, y1: number): number {
  const xa = Math.max(0, Math.trunc(x0));
  const xb = Math.min(W, Math.trunc(x1));
  const ya = Math.max(0, Math.trunc(y0));
  const yb = Math.min(H, Math.trunc(y1));
  if (xb <= xa || yb <= ya) return 0;
  let s = 0;
  for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) s += m[y * W + x];
  return s / ((xb - xa) * (yb - ya));
}

/* ── 공용 조각 ── */
interface Ctx {
  W: number;
  H: number;
  wm: Mask;
  g0: Mask;
  th: number;
  rgba: Uint8ClampedArray;
}

/** 골대 안은 비친다(그물·뒤 배경): 크로스바만큼 밝은 부분이 이보다 많으면 건물 창문 격자·구름이다. 실제·가상 골대 0~0.18, 잘못 잡은 것 0.37~1 */
const SOLID = 0.3;

/**
 * 한쪽이 짧은 토막인데 크로스바가 그 토막을 지나 계속되면(또는 화면 끝에 닿으면) 기둥이 아니다 —
 * 크로스바 아래로 비친 하늘·그물 조각을 '아래가 가려진 기둥'으로 잡는 일을 막는다.
 */
function barRunsPast(c: Ctx, l: Box, r: Box): boolean {
  const { W, H, wm, th } = c;
  const hmax = Math.max(l[3], r[3]);
  if (Math.min(l[3], r[3]) > 0.65 * hmax) return false;
  const right = r[3] < l[3];
  const p = right ? r : l;
  const lx = l[0] + l[2] / 2;
  const rx = r[0] + r[2] / 2;
  // 땅까지 보이는 기둥 높이의 4.2배보다 넓은 골대는 없다 (성인 3배, 비스듬히 봐도 3.6배)
  if (rx - lx > 4.2 * hmax) return true;
  const slope = (r[1] - l[1]) / (rx - lx);
  // 토막 꼭대기는 크로스바보다 조금 아래일 수 있다
  const up = Math.max(5, Math.trunc(0.2 * hmax));
  const need = Math.max(6, Math.trunc(0.25 * hmax));
  const from = right ? p[0] + p[2] + 4 : p[0] - 4;
  let n = 0;
  let hit = 0;
  for (let i = 0; i < need; i++) {
    const x = Math.trunc(right ? from + i : from - i);
    if (x < 0 || x >= W) break;
    n++;
    if (anyNear(wm, W, H, x, Math.trunc(l[1] + th + slope * (x - lx)), up)) hit++;
  }
  return n < need || hit > 0.8 * n;
}

/** 두 기둥(위·아래 점)과 크로스바로 둘러싸인 안쪽이 크로스바만큼 밝은 비율 */
function solidInside(c: Ctx, tl: Pt, tr: Pt, bl: Pt, br: Pt): number {
  const { W, H, rgba } = c;
  const at = (x: number, y: number) => {
    const xx = Math.round(x);
    const yy = Math.round(y);
    if (xx < 0 || xx >= W || yy < 0 || yy >= H) return -1;
    const j = (yy * W + xx) * 4;
    return Math.max(rgba[j], rgba[j + 1], rgba[j + 2]);
  };
  const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  const bar: number[] = [];
  for (let i = 5; i <= 95; i++) {
    const [x, y] = lerp(tl, tr, i / 100);
    // 기둥 꼭대기가 크로스바보다 몇 px 아래로 잡힐 수 있어 위아래로 가장 밝은 곳을 본다
    let v = 0;
    for (let d = -3 * c.th; d <= 2 * c.th; d++) v = Math.max(v, at(x, y + d));
    bar.push(v);
  }
  const lit = 0.8 * median(bar);
  let n = 0;
  let hit = 0;
  for (let i = 8; i <= 92; i += 2) {
    const a = lerp(tl, tr, i / 100);
    const b = lerp(bl, br, i / 100);
    for (let k = 12; k <= 88; k += 2) {
      const [x, y] = lerp(a, b, k / 100);
      const v = at(x, y);
      if (v < 0) continue;
      n++;
      if (v > lit) hit++;
    }
  }
  return n ? hit / n : 0;
}

/** 세로로 긴 흰 조각들 (가려져 끊긴 기둥 조각은 잇는다) */
function postPieces(c: Ctx, vmin: number): Box[] {
  const { W, H, wm, th } = c;
  const vert = openMask(wm, W, H, th, vmin);
  const { stats } = components(vert, W, H);
  const raw = stats
    .slice(1)
    .map((s) => s.box)
    .filter((b) => b[2] < W / 40)
    .sort((a, b) => a[1] - b[1]);
  const merged: Box[] = [];
  for (const p of raw) {
    const m = merged.find((m) => Math.abs(m[0] + m[2] / 2 - (p[0] + p[2] / 2)) < 5 && p[1] - (m[1] + m[3]) >= 0 && p[1] - (m[1] + m[3]) < 60);
    if (m) {
      const x0 = Math.min(m[0], p[0]);
      const x1 = Math.max(m[0] + m[2], p[0] + p[2]);
      m[0] = x0;
      m[2] = x1 - x0;
      m[3] = p[1] + p[3] - m[1];
    } else merged.push([...p] as Box);
  }
  return merged;
}

/** 경기장 잔디 = 화면 아래쪽에 닿는 큰 잔디 덩어리 */
function grassMask(c: Ctx): Mask {
  const { W, H, g0 } = c;
  const closed = closeMask(g0, W, H, 1, Math.max(9, Math.floor(H / 40)));
  const { labels, stats } = components(closed, W, H);
  const keep = new Uint8Array(stats.length);
  for (let i = Math.floor(0.85 * H) * W; i < W * H; i++) {
    const l = labels[i];
    if (l && stats[l].area > 0.05 * H * W) keep[l] = 1;
  }
  const out = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (keep[labels[i]] && g0[i]) out[i] = 1;
  return out;
}

function grassBelow(c: Ctx, grass: Mask, p: Box): number {
  const [x, y, w, h] = p;
  const cx = x + w / 2;
  const b = y + h;
  return winMean(grass, c.W, c.H, Math.max(0, cx - 2 * w - 3), cx + 2 * w + 4, b + 2, b + 2 + Math.max(6, 0.15 * h));
}

/** 기둥 꼭대기 바로 위로 끊김 없이 이어지는 흰 세로선 길이 */
function runAbove(c: Ctx, p: Box): number {
  const { W, wm } = c;
  const cx = Math.trunc(p[0] + p[2] / 2);
  const top = Math.max(0, Math.trunc(p[1] - 2));
  let n = 0;
  for (let y = top - 1; y >= 0; y--) {
    let any = false;
    for (let x = Math.max(0, cx - 1); x < Math.min(W, cx + 2); x++) if (wm[y * W + x]) any = true;
    if (!any) return n;
    n++;
  }
  return n;
}

/** 기둥 중심선 x = a·y + b (줄마다 흰 구간 가운데) */
function postFit(c: Ctx, p: Box, from: number, to: number): [number, number] | null {
  const { W, wm } = c;
  const [x, y, w, h] = p.map((v) => Math.trunc(v));
  const ys: number[] = [];
  const xs: number[] = [];
  const xa = Math.max(0, x - 3);
  const xb = Math.min(W, x + w + 3);
  for (let yy = y + from; yy < y + h - to; yy++) {
    let n = 0;
    let s = 0;
    for (let xx = xa; xx < xb; xx++)
      if (wm[yy * W + xx]) {
        n++;
        s += xx;
      }
    if (n > 0 && n <= w + 4) {
      ys.push(yy);
      xs.push(s / n);
    }
  }
  if (ys.length < 5) return null;
  return fit1(ys, xs);
}

function postThick(c: Ctx, p: Box): number {
  const { W, wm } = c;
  const [x, y, w, h] = p.map((v) => Math.trunc(v));
  const lens: number[] = [];
  for (let yy = y + 2; yy < y + h - 1; yy++) {
    let n = 0;
    for (let xx = Math.max(0, x - 3); xx < Math.min(W, x + w + 3); xx++) n += wm[yy * W + xx];
    if (n > 0 && n <= w + 4) lens.push(n);
  }
  return lens.length ? median(lens) : w;
}

/** 경기장 위쪽 끝 y (열마다) */
function fieldEdge(c: Ctx, gap = 25): Float64Array {
  const { W, H, wm, g0 } = c;
  const edge = new Float64Array(W).fill(H);
  for (let x = 0; x < W; x += 4) {
    let miss = 0;
    let top = H;
    for (let y = H - 1; y >= 0; y--) {
      const i = y * W + x;
      if (g0[i] || wm[i]) {
        top = y;
        miss = 0;
      } else if (++miss > gap) break;
    }
    for (let k = x; k < Math.min(W, x + 4); k++) edge[k] = top;
  }
  const k = 31;
  const half = k >> 1;
  const out = new Float64Array(W);
  for (let i = 0; i < W; i++) {
    const win: number[] = [];
    for (let j = i - half; j <= i + half; j++) win.push(edge[Math.min(W - 1, Math.max(0, j))]);
    out[i] = median(win);
  }
  return out;
}

/* ── 골대 전체 ── */
interface Full {
  corners: [Pt, Pt, Pt, Pt]; // BL BR TR TL
  bottomOk: [boolean, boolean];
}

function goalFull(c: Ctx, relaxed: boolean, edge: Float64Array, grass: () => Mask): Full | null {
  const { W, H, wm, th } = c;
  const vmin = relaxed ? Math.max(12, Math.floor(H / 60)) : Math.max(20, Math.floor(H / 30));
  let posts = postPieces(c, vmin).filter((p) => p[3] > (relaxed ? H / 60 : H / 25) && p[2] < Math.max(p[3] / 5, relaxed ? th + 3 : 0));
  let grassy: Set<Box>;
  let occluded = new Set<Box>();
  if (relaxed) {
    const gm = grass();
    grassy = new Set(posts.filter((p) => grassBelow(c, gm, p) > 0.6));
    occluded = new Set(posts.filter((p) => grassBelow(c, gm, p) < 0.5));
  } else {
    const onGrass = (p: Box) => {
      const [x, y, w, h] = p;
      const e = edge[Math.min(W - 1, Math.max(0, Math.trunc(x + w / 2)))];
      return y + h > e - 0.35 * h;
    };
    grassy = new Set(posts.filter(onGrass));
    posts = posts.filter((p) => grassy.has(p));
  }
  let best: [number, Box, Box] | null = null;
  for (const l of posts) {
    for (const r of posts) {
      if (r[0] <= l[0] + l[2]) continue;
      const hmax = Math.max(l[3], r[3]);
      const sep = r[0] + r[2] / 2 - (l[0] + l[2] / 2);
      if (!(1.3 * hmax < sep && sep < 5.5 * hmax) || Math.abs(l[1] - r[1]) > 0.35 * hmax) continue;
      const xa = Math.trunc(l[0] + l[2]);
      const xb = Math.trunc(r[0]);
      let hits = 0;
      let total = 0;
      for (let x = xa; x < xb; x++) {
        const t = r[0] === l[0] + l[2] ? 0 : (x - (l[0] + l[2])) / (r[0] - (l[0] + l[2]));
        const y = Math.trunc(l[1] + th + Math.min(1, Math.max(0, t)) * (r[1] - l[1]));
        total++;
        if (anyNear(wm, W, H, x, y)) hits++;
      }
      const frac = total ? hits / total : 0;
      if (frac < (relaxed ? 0.75 : 0.6) || !(grassy.has(l) || grassy.has(r))) continue;
      if (relaxed && (Math.min(l[1], r[1]) < 0.03 * H || l[0] < 0.02 * W || r[0] + r[2] > 0.98 * W)) continue;
      if (relaxed && !(grassy.has(l) && grassy.has(r))) {
        const [short, tall] = grassy.has(r) ? [l, r] : [r, l];
        if (!(H / 25 < tall[3] && tall[3] < 0.6 * H) || !occluded.has(short) || short[3] > tall[3] || Math.abs(short[1] - tall[1]) > 0.15 * tall[3]) continue;
        if (Math.max(runAbove(c, l), runAbove(c, r)) > 0.3 * hmax) continue;
        const ext = Math.trunc(0.25 * sep);
        const outFrac = (from: number, to: number, y: number) => {
          const f: boolean[] = [];
          for (let x = from; x < to && f.length < ext; x++) f.push(anyNear(wm, W, H, x, y));
          return f.length ? f.filter(Boolean).length / f.length : 0;
        };
        const outL = outFrac(Math.max(0, Math.trunc(l[0]) - ext), Math.max(0, Math.trunc(l[0]) - 4), Math.trunc(l[1] + th));
        const outR = outFrac(Math.trunc(r[0] + r[2]) + 4, Math.min(W, Math.trunc(r[0] + r[2]) + ext), Math.trunc(r[1] + th));
        if (outL > 0.6 && outR > 0.6) continue;
      }
      const s = frac * sep + l[3] + r[3] - 2 * Math.abs(l[3] - r[3]);
      if (best && s <= best[0]) continue;
      if (barRunsPast(c, l, r)) continue;
      // 아래가 가려진 기둥이 있어도 긴 쪽 높이로 안쪽을 본다
      const lx = l[0] + l[2] / 2;
      const rx = r[0] + r[2] / 2;
      if (solidInside(c, [lx, l[1] + th / 2], [rx, r[1] + th / 2], [lx, l[1] + hmax], [rx, r[1] + hmax]) > SOLID) continue;
      best = [s, l, r];
    }
  }
  if (!best) return null;
  const [, l, r] = best;
  const cl = postFit(c, l, 3, 2);
  const cr = postFit(c, r, 3, 2);
  if (!cl || !cr) return null;
  const lb = l[1] + l[3];
  const rb = r[1] + r[3];
  // 크로스바: 두 기둥 꼭대기 사이 각 열에서, 예상 높이 근처의 짧은 흰 구간 중심
  const xa = Math.trunc(pv(cl, l[1]) + l[2]);
  const xb = Math.trunc(pv(cr, r[1]) - r[2]);
  const bx: number[] = [];
  const by: number[] = [];
  for (let x = xa; x < xb; x++) {
    const yExp = l[1] + ((x - xa) / (xb - xa)) * (r[1] - l[1]);
    const y0 = Math.trunc(Math.max(0, yExp - 8));
    const col = colHits(wm, W, H, x, y0, Math.trunc(yExp + 12));
    if (!col.length) continue;
    const run = runsOf(col).reduce((a, b) => (b.length > a.length ? b : a));
    if (run.length > 3 * th + 6) continue;
    bx.push(x);
    by.push(mean(run) + y0);
  }
  if (bx.length < 0.3 * (xb - xa) || bx.length < 2) return null;
  const cb = fit1(bx, by);
  if (!cb) return null;
  const inter = (cp: [number, number]): Pt => {
    const y = (cb[0] * cp[1] + cb[1]) / (1 - cb[0] * cp[0]);
    return [cp[0] * y + cp[1], y];
  };
  const TL = inter(cl);
  const TR = inter(cr);
  // 아래가 가려진 기둥은 보이는 끝까지만 — 짧은 토막의 기울기로 땅까지 이으면 몇 픽셀 오차가 열 배로 커진다
  const BL: Pt = [pv(cl, lb), lb];
  const BR: Pt = [pv(cr, rb), rb];
  const hl = BL[1] - TL[1];
  const hr = BR[1] - TR[1];
  const bottomOk: [boolean, boolean] = [hl > 0.85 * hr, hr > 0.85 * hl];
  if (relaxed) {
    const m = 0.02 * W;
    if (Math.min(TL[0], BL[0]) < m || Math.max(TR[0], BR[0]) > W - m || Math.min(TL[1], TR[1]) < 0.03 * H) return null;
  }
  return { corners: [BL, BR, TR, TL], bottomOk };
}

/* ── 골대 일부만 보일 때 ── */
interface Partial {
  corners: (Pt | null)[]; // BL BR TR TL
  lines: { postL?: Pt[]; postR?: Pt[]; bar?: Pt[] };
  side: 'L' | 'R';
}

function traceBar(c: Ctx, x0: number, dirn: number, ylim: [number, number]): { P: Pt[]; edge: boolean; thick: number } {
  const { W, H, wm, th } = c;
  let pts: Pt[] = [];
  let runsLen: number[] = [];
  let miss = 0;
  let yPred: number | null = null;
  let slope = 0;
  const gap = Math.max(8, Math.trunc(0.015 * W));
  const thick = 3 * th + 6;
  let x = Math.round(x0);
  while (x >= 0 && x < W) {
    let lo: number;
    let hi: number;
    if (yPred === null) [lo, hi] = ylim;
    else {
      lo = yPred - 4 - 0.3 * miss;
      hi = yPred + 5 + 0.3 * miss;
    }
    lo = Math.trunc(Math.max(0, lo));
    hi = Math.trunc(Math.min(H, hi));
    const col = colHits(wm, W, H, x, lo, hi);
    let hit: number | null = null;
    let runLen = 0;
    if (col.length) {
      const runs = runsOf(col).filter((r) => r.length <= thick);
      if (runs.length) {
        const ref: number = yPred !== null ? yPred : 0.5 * (ylim[0] + ylim[1]);
        const run: number[] = runs.reduce((a: number[], b: number[]) => (Math.abs(mean(b) + lo - ref) < Math.abs(mean(a) + lo - ref) ? b : a));
        hit = mean(run) + lo;
        runLen = run.length;
      }
    }
    if (hit !== null) {
      pts.push([x, hit]);
      runsLen.push(runLen);
      miss = 0;
      if (pts.length >= 6) {
        const P = pts.slice(-40);
        const pxs = P.map((p) => p[0]);
        if (Math.max(...pxs) - Math.min(...pxs) > 3) {
          const f = fit1(
            pxs,
            P.map((p) => p[1]),
          );
          if (f) {
            slope = f[0];
            yPred = slope * (x + dirn) + f[1];
          } else yPred = hit;
        } else yPred = hit;
      } else yPred = hit;
    } else {
      miss++;
      if (miss > gap || (!pts.length && Math.abs(x - x0) > gap)) break;
      if (yPred !== null) yPred += slope * dirn;
    }
    x += dirn;
  }
  // 크로스바는 곧다: 앞부분 직선에서 벗어나기 시작하면 거기서 자른다
  let k = Math.min(pts.length, 30);
  while (k < pts.length) {
    const head = pts.slice(0, k);
    const f = fit1(
      head.map((p) => p[0]),
      head.map((p) => p[1]),
    );
    const nxt = pts.slice(k, k + 20);
    const bad = f ? nxt.findIndex((p) => Math.abs(p[1] - pv(f, p[0])) > 3 + 0.5 * th) : -1;
    if (bad >= 0) {
      k += bad;
      break;
    }
    k += nxt.length;
  }
  pts = pts.slice(0, k);
  runsLen = runsLen.slice(0, k);
  const last = pts[pts.length - 1];
  const edge = !!last && (last[0] <= gap + 2 || last[0] >= W - gap - 3);
  return { P: pts, edge, thick: runsLen.length ? median(runsLen) : 0 };
}

function goalPartial(c: Ctx, grass: () => Mask): Partial | null {
  const { W, H, wm, th } = c;
  const posts = postPieces(c, Math.max(12, Math.floor(H / 60))).filter(
    (p) => p[3] > H / 40 && p[2] < Math.max(p[3] / 5, th + 3) && 0.02 * W < p[0] && p[0] + p[2] < 0.98 * W && p[1] > 0.03 * H,
  );
  if (!posts.length) return null;
  const gm = grass();
  const grassGap = (x: number, y: number) => {
    for (let yy = Math.trunc(Math.max(0, y)); yy < H; yy++)
      for (let xx = Math.max(0, Math.trunc(x - 2)); xx < Math.min(W, Math.trunc(x + 3)); xx++) if (gm[yy * W + xx]) return yy - Math.trunc(Math.max(0, y));
    return H;
  };
  const outsideCover = (xFrom: number, xTo: number, cb: [number, number], thick: number) => {
    const a = Math.trunc(Math.max(0, Math.min(xFrom, xTo)));
    const b = Math.trunc(Math.min(W, Math.max(xFrom, xTo)));
    if (b - a < 4) return 0;
    const need = Math.max(2, Math.trunc(0.6 * thick));
    const hit: boolean[] = [];
    for (let x = a; x < b; x++) {
      const y = Math.round(pv(cb, x));
      const col: boolean[] = [];
      for (let yy = Math.max(0, y - 3 - need); yy < Math.min(H, y + 4 + need); yy++) col.push(!!wm[yy * W + x]);
      hit.push(longestRun(col) >= need);
    }
    return longestRun(hit) / hit.length;
  };
  const linePts = (cf: [number, number], y0: number, y1: number): Pt[] =>
    Array.from({ length: 6 }, (_, i) => {
      const y = y0 + ((y1 - y0) * i) / 5;
      return [pv(cf, y), y] as Pt;
    });

  let best: [number, Partial] | null = null;
  for (const p of posts) {
    const ph = p[3];
    if (runAbove(c, p) > 0.3 * ph) continue; // 울타리 기둥
    const cl = postFit(c, p, 2, 1);
    if (!cl) continue;
    const pt = postThick(c, p);
    const topX = pv(cl, p[1]);
    for (const dirn of [1, -1]) {
      const { P, edge, thick: bthick } = traceBar(c, topX + dirn * (p[2] / 2 + 2), dirn, [p[1] - 4, p[1] + 3 * th + 8]);
      const pxs = P.map((q) => q[0]);
      const blen = P.length > 1 ? Math.max(...pxs) - Math.min(...pxs) : 0;
      if (blen < Math.max(15, 0.5 * ph) || bthick < Math.max(2, 0.3 * pt)) continue;
      const cb = fit1(
        pxs,
        P.map((q) => q[1]),
      );
      if (!cb) continue;
      const res = P.map((q) => q[1] - pv(cb, q[0]));
      const rm = mean(res);
      const sd = Math.sqrt(mean(res.map((r) => (r - rm) ** 2)));
      if (Math.abs(cb[0]) > 0.5 || sd > 1.5 + th) continue;
      const outer = topX - dirn * (p[2] / 2 + 4);
      if (outsideCover(outer, outer - dirn * Math.max(20, 0.4 * ph), cb, bthick) > 0.7) continue;
      const side: 'L' | 'R' = dirn === 1 ? 'L' : 'R';
      const [a_, b_] = cl;
      const [c_, d_] = cb;
      const yt = (c_ * b_ + d_) / (1 - c_ * a_);
      const top: Pt = [a_ * yt + b_, yt];
      const corners: (Pt | null)[] = [null, null, null, null];
      const [ti, bi] = side === 'L' ? [3, 0] : [2, 1];
      corners[ti] = top;
      const bottomY = p[1] + p[3];
      if (bottomY < H - 3 && grassBelow(c, gm, p) > 0.6 && ph > H / 18) corners[bi] = [pv(cl, bottomY), bottomY];
      const lines: Partial['lines'] = { [side === 'L' ? 'postL' : 'postR']: linePts(cl, p[1] + 0.1 * ph, bottomY - 2) };
      // 크로스바 위에 꼭대기가 놓인 다른 기둥 — 크로스바 끝 쪽에 가장 가까운 것
      let far: [Box, [number, number]] | null = null;
      const xe = P[P.length - 1][0];
      const others = [...posts].sort((q1, q2) => Math.abs(q1[0] + q1[2] / 2 - xe) - Math.abs(q2[0] + q2[2] / 2 - xe));
      for (const q of others) {
        if (q === p) continue;
        const qx = q[0] + q[2] / 2;
        const inside = (qx - topX) * dirn > 0.3 * blen && (xe - qx) * dirn > -(q[2] + 8);
        // 크로스바가 지나쳐 가는 짧은 토막은 반대쪽 기둥이 아니라 아래로 비친 하늘·그물이다
        if (q[3] < 0.65 * ph && (edge || (xe - qx) * dirn > q[2] + 8)) continue;
        if (!inside || Math.abs(q[1] - pv(cb, qx)) > Math.max(6, 0.08 * q[3]) || runAbove(c, q) > 0.3 * q[3]) continue;
        const cq = postFit(c, q, 2, 1);
        if (cq) {
          far = [q, cq];
          break;
        }
      }
      if (far && (xe - (far[0][0] + far[0][2] / 2)) * dirn > Math.max(far[0][2] + 8, 0.25 * Math.abs(far[0][0] - topX))) continue;
      if (far) {
        const [q, cq] = far;
        const y2 = (c_ * cq[1] + d_) / (1 - c_ * cq[0]);
        const [fti, fbi] = side === 'L' ? [2, 1] : [3, 0];
        corners[fti] = [cq[0] * y2 + cq[1], y2];
        const qb = q[1] + q[3];
        lines[side === 'L' ? 'postR' : 'postL'] = linePts(cq, q[1] + 0.1 * q[3], qb - 2);
        if (qb < H - 3 && grassBelow(c, gm, q) > 0.6 && q[3] > H / 18) corners[fbi] = [pv(cq, qb), qb];
        const span = Math.abs((corners[fti] as Pt)[0] - top[0]);
        if (span < 15 * Math.max(bthick, 1)) continue;
        if (corners[bi] === null && corners[fbi] === null) {
          const gap = Math.min(grassGap(top[0], p[1] + ph), grassGap((corners[fti] as Pt)[0], qb));
          const gg = gap + Math.min(ph, q[3]);
          if ((gap < H && !(0.15 * span < gg && gg < 1.2 * span)) || Math.max(ph, q[3]) > 0.7 * span) continue;
        }
      } else if (!edge && blen < 1.2 * ph) continue;
      if (corners[bi] !== null && ph < 8 * pt) continue;
      const end: Pt = [xe, pv(cb, xe)];
      if (solidInside(c, top, end, [pv(cl, bottomY), bottomY], [xe, end[1] + ph]) > SOLID) continue;
      const nKnown = corners.filter(Boolean).length;
      if (nKnown < 2) continue;
      const nb = Math.min(10, P.length);
      lines.bar = Array.from({ length: nb }, (_, i) => P[Math.trunc((i * (P.length - 1)) / Math.max(1, nb - 1))]);
      const score = 1000 * nKnown + blen + ph;
      if (!best || score > best[0]) best = [score, { corners, lines, side }];
    }
  }
  return best ? best[1] : null;
}

/* ── 앱에서 쓰는 모양으로 ── */
export interface DetectedGoal {
  /** 골대 네 차례 (왼쪽 아래 → 오른쪽 아래 → 오른쪽 위 → 왼쪽 위), 안 보이면 null */
  pts: (Pt | null)[];
  modes: GoalMode[];
  /** 골대 전체를 찾았나 (false = 일부만) */
  full: boolean;
  /** 엄격한 검사로 두 기둥(땅까지)과 크로스바를 다 찾음 — 묻지 않고 넘어가도 될 만큼 확실 */
  sure: boolean;
}

/** 아래로 가장 낮은 점 (기둥이 보이는 가장 아래) */
const lowest = (ps: Pt[]) => ps.reduce((a, b) => (b[1] > a[1] ? b : a));

/**
 * 한 장면의 RGBA 픽셀에서 골대를 찾는다. 처리 좌표 그대로 돌려준다.
 * 화면이 어두우면(저녁) 밝게 늘려서 본다 — 그렇게 찾은 것은 한 번 묻는다(sure = false).
 */
export function detectGoal(rgba: Uint8ClampedArray, W: number, H: number): DetectedGoal | null {
  const lit = brighten(rgba);
  // 어두운 화면에서 흰 문턱값을 넘는 것은 골대가 아니라 하늘·불빛이라, 밝게 늘린 화면으로만 본다
  const px = lit ?? rgba;
  let found = detectAt(px, W, H);
  if (!found?.sure) {
    // 확실하지 않으면 가는 흰 줄만 남긴 화면에서도 찾아, 뚜렷하게 더 큰 골대가 나오면 그쪽을 쓴다 (작은 것은 창문·울타리일 때가 많다)
    const thin = detectAt(px, W, H, true);
    if (thin && (!found || tall(thin) > 1.3 * tall(found))) found = { ...thin, sure: false };
  }
  return found && (lit ? { ...found, sure: false } : found);
}

/** 보이는 기둥 중 긴 쪽의 높이 px */
function tall(g: DetectedGoal): number {
  const h = (a: Pt | null, b: Pt | null) => (a && b ? Math.abs(a[1] - b[1]) : 0);
  return Math.max(h(g.pts[0], g.pts[3]), h(g.pts[1], g.pts[2]));
}

/** 가장 밝은 곳도 어두우면(저녁) 밝게 늘린 화면, 아니면 null */
function brighten(rgba: Uint8ClampedArray): Uint8ClampedArray | null {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let j = 0; j < rgba.length; j += 4 * 7, n++) hist[Math.max(rgba[j], rgba[j + 1], rgba[j + 2])]++;
  let top = 255;
  for (let c = 0; top > 0 && c + hist[top] < 0.005 * n; top--) c += hist[top];
  if (top >= 175 || top < 40) return null;
  const k = 235 / top;
  const lit = new Uint8ClampedArray(rgba.length);
  for (let j = 0; j < rgba.length; j++) lit[j] = j % 4 === 3 ? rgba[j] : rgba[j] * k;
  return lit;
}

/** 창 k 로 줄이기(최소)·늘리기(최대) — 한 줄씩, 창 크기와 상관없이 같은 시간 (van Herk) */
function slide(src: Uint8Array, W: number, H: number, k: number, horiz: boolean, min: boolean): Uint8Array {
  const out = new Uint8Array(W * H);
  const len = horiz ? W : H;
  const lines = horiz ? H : W;
  const step = horiz ? 1 : W;
  const a = k >> 1;
  const pad = min ? 255 : 0;
  const n = len + 2 * k;
  const v = new Uint8Array(n);
  const f = new Uint8Array(n);
  const g = new Uint8Array(n);
  for (let l = 0; l < lines; l++) {
    const base = horiz ? l * W : l;
    v.fill(pad);
    for (let t = 0; t < len; t++) v[t + a] = src[base + t * step];
    for (let t = 0; t < n; t++) f[t] = t % k === 0 ? v[t] : min ? Math.min(f[t - 1], v[t]) : Math.max(f[t - 1], v[t]);
    for (let t = n - 1; t >= 0; t--) g[t] = t === n - 1 || t % k === k - 1 ? v[t] : min ? Math.min(g[t + 1], v[t]) : Math.max(g[t + 1], v[t]);
    for (let t = 0; t < len; t++) out[base + t * step] = min ? Math.min(g[t], f[t + k - 1]) : Math.max(g[t], f[t + k - 1]);
  }
  return out;
}

/** 흰 것 중 둘레보다 밝은 가는 줄만 남긴다 — 뿌연 하늘·구름과 골대가 한 덩어리로 붙은 화면용 */
function thinOnly(rgba: Uint8ClampedArray, white: Mask, W: number, H: number): Mask {
  const v = new Uint8Array(W * H);
  for (let i = 0, j = 0; i < v.length; i++, j += 4) v[i] = Math.max(rgba[j], rgba[j + 1], rgba[j + 2]);
  const k = Math.max(9, Math.round(W / 60)) | 1;
  const out = new Uint8Array(W * H);
  for (const horiz of [true, false]) {
    const open = slide(slide(v, W, H, k, horiz, true), W, H, k, horiz, false);
    for (let i = 0; i < v.length; i++) if (white[i] && v[i] - open[i] > 12) out[i] = 1;
  }
  return out;
}

function detectAt(rgba: Uint8ClampedArray, W: number, H: number, thin = false): DetectedGoal | null {
  const m = hsvMasks(rgba, W, H);
  const grass = m.grass;
  const white = thin ? thinOnly(rgba, m.white, W, H) : m.white;
  const c: Ctx = { W, H, wm: white, g0: grass, th: Math.max(3, Math.round(W / 640)), rgba };
  let gm: Mask | null = null;
  const grassLazy = () => (gm ??= grassMask(c));

  const edge = fieldEdge(c);
  const strict = goalFull(c, false, edge, grassLazy);
  const full = strict ?? goalFull(c, true, edge, grassLazy);
  if (full) {
    // 아래가 가려진 기둥은 '보이는 끝'(그 기둥 선 위의 점)으로 넘긴다
    const modes: GoalMode[] = [full.bottomOk[0] ? 'corner' : 'edge', full.bottomOk[1] ? 'corner' : 'edge', 'corner', 'corner'];
    const both = full.bottomOk[0] && full.bottomOk[1];
    // 너무 작게 잡힌 골대는 뒤 울타리·벤치 지붕 같은 다른 물체일 때가 많다 — 그땐 한 번 묻는다
    const [lb, rb, rt, lt] = full.corners;
    const hPx = Math.min(lb[1] - lt[1], rb[1] - rt[1]);
    const big = hPx >= 0.07 * H;
    return { pts: [...full.corners], modes, full: both, sure: !!strict && both && big };
  }
  const part = goalPartial(c, grassLazy);
  if (!part) return null;
  const pts: (Pt | null)[] = [];
  const modes: GoalMode[] = [];
  const postKey = ['postL', 'postR'] as const;
  for (let i = 0; i < 4; i++) {
    const k = part.corners[i];
    if (k) {
      pts.push(k);
      modes.push('corner');
      continue;
    }
    if (i < 2) {
      // 기둥 아래가 안 보임: 그 기둥이 보이면 보이는 가장 아래 점
      const ln = part.lines[postKey[i]];
      if (ln?.length) {
        pts.push(lowest(ln));
        modes.push('edge');
      } else {
        pts.push(null);
        modes.push('none');
      }
    } else {
      // 위 모서리가 안 보임: 크로스바가 화면 밖으로 나간 쪽이면 크로스바가 보이는 끝
      const bar = part.lines.bar;
      const wantRight = i === 2;
      if (bar?.length && (part.side === 'L') === wantRight) {
        const end = bar.reduce((a, b) => (wantRight ? (b[0] > a[0] ? b : a) : b[0] < a[0] ? b : a));
        pts.push(end);
        modes.push('edge');
      } else {
        pts.push(null);
        modes.push('none');
      }
    }
  }
  return { pts, modes, full: false, sure: false };
}

/** 캔버스(처리 해상도 장면)에서 바로 찾기 */
export function detectGoalOnCanvas(canvas: HTMLCanvasElement): DetectedGoal | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !canvas.width || !canvas.height) return null;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return detectGoal(img.data, canvas.width, canvas.height);
}
