/**
 * 공이 골망·골대에 닿는 순간 찾기 — '도착 시간' 측정 방법에 쓴다.
 *
 * 공 바로 뒤에서 찍으면 앞으로 가는 속도가 화면에 거의 드러나지 않아, 화면 궤적만으로는 속도가 10~20% 틀려도 잘 맞아 보인다.
 * 공이 골망에 닿으면 화면에서 움직임이 갑자기 꺾인다. 그 순간까지 걸린 시간과 공 → 골대 거리는 앞으로 가는 속도를 바로 말해 준다.
 *
 * 골대에 닿은 것이 아니면(땅에 튀김, 벽, 골대 밖) 쓰지 않는다.
 */
import { goalObject, type Cam, type GoalKind } from './camera';
import { solveLinear } from './lm';
import type { HitAt } from './method';
import { positionAt, refitWithGate, residualsPx, type FitResult, type Obs } from './physics';
import type { TrackPoint } from './track';

export interface Arrival {
  /** 닿은 시각 (영상 시각, 초) */
  t: number;
  u: number;
  v: number;
  at: HitAt;
}

/** 정규 방정식으로 푼 선형 최소제곱: A 의 열들로 y 를 맞춘다 */
function solve(rows: number[][], y: number[]): number[] | null {
  const n = rows[0].length;
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)));
  return solveLinear(A, Array.from({ length: n }, (_, i) => rows.reduce((s, r, k) => s + r[i] * y[k], 0)));
}

export interface Break {
  t: number;
  u: number;
  v: number;
  /** 꺾이기 직전·직후 화면 속도 (px/초) */
  before: [number, number];
  after: [number, number];
  /** 꺾임이 잡음의 몇 배인지 */
  score: number;
}

/** 꺾이기 전 이만큼(초)의 점과 뒤 이만큼의 점을 본다 */
const PRE = 0.3;
const POST = 0.13;

/**
 * 화면 움직임이 꺾이는 순간들. 매끄러운 곡선(2차) + 어느 순간부터 더해지는 직선으로 맞춰, 그 직선이 얼마나 뚜렷한지 본다.
 * 순간은 장면 사이도 될 수 있다. noise = 점 하나가 틀릴 수 있는 px,
 * range = 화면 궤적만으로 구한 속도가 틀릴 수 있는 폭 (km/h), given = 사람이 장면을 보고 적은 닿은 순간 (있으면 찾지 않고 그대로 쓴다)
 */
export function findBreaks(pts: TrackPoint[], from: number, noise: number): Break[] {
  const out: Break[] = [];
  for (let k = 5; k + 3 < pts.length; k++) {
    if (pts[k].t < from) continue;
    const gap = pts[k + 1].t - pts[k].t;
    for (let j = 0; j < 4; j++) {
      const t = pts[k].t + (gap * j) / 4;
      // 공을 몇 장면 놓쳤으면 조금 더 멀리까지 본다
      const pre = pts.slice(0, k + 1).filter((p, i) => t - p.t <= PRE || (i > k - 8 && t - p.t <= 1.5 * PRE));
      const post = pts.slice(k + 1).filter((p, i) => p.t - t <= POST || (i < 4 && p.t - t <= 2 * POST));
      if (pre.length < 6 || post.length < 3) continue;
      const w = [...pre, ...post];
      const rows = w.map((p) => {
        const x = p.t - t;
        return [1, x, x * x, Math.max(0, x)];
      });
      const fu = solve(rows, w.map((p) => p.u));
      const fv = solve(rows, w.map((p) => p.v));
      if (!fu || !fv) continue;
      const e = rows.map((r, i) => Math.hypot(w[i].u - r.reduce((s, x, q) => s + x * fu[q], 0), w[i].v - r.reduce((s, x, q) => s + x * fv[q], 0)));
      const sig = Math.max(noise, Math.sqrt(e.reduce((s, x) => s + x * x, 0) / Math.max(1, w.length - 4)));
      out.push({ t, u: fu[0], v: fv[0], before: [fu[1], fv[1]], after: [fu[1] + fu[3], fv[1] + fv[3]], score: (Math.hypot(fu[3], fv[3]) * POST) / sig });
    }
  }
  return out;
}

/** 골망에 닿는 깊이: 골라인에서 이만큼 안쪽. 골대마다 골망이 처진 정도가 달라 0.5m 쯤은 틀릴 수 있다 (시속 90 km 공이면 0.02초) */
const NET_DEPTH: Record<GoalKind, number> = { adult: 1.2, youth: 1.0, futsal: 0.8 };
/** 골망은 이보다 깊지 않다 — 아직 날고 있는 공은 골라인에서 이보다 안쪽일 수 없다 */
const NET_MAX = 2;
/** 꺾임이 잡음의 이 배수를 넘어야 닿은 것으로 본다 */
const MIN_SCORE = 8;
/** 이 안(초)에서 가장 뚜렷한 꺾임만 본다 */
const PEAK = 0.08;
/** 화면 궤적만으로 맞춘 비행이 그 순간 골라인에서 이보다 멀면 (공 → 골대 거리의 비율) 골대가 아니라 벽·사람·땅에 닿은 것이다 */
const FAR = 0.35;
/** 맞춘 비행의 높이가 이보다 낮을 때 (m) 위쪽으로 꺾이면 골망이 아니라 땅에 튄 것으로 본다 */
const LOW = 0.45;
/** 어느 꺾임이 닿은 순간인지 가릴 때: 그 순간 골대에 있었다고 못 박고 (1m 어긋나면 12px 어긋난 셈) 화면과 맞는지 본다 */
const PIN = 12;
/** 속도를 낼 때: 골망 깊이를 0.5m 쯤 모르니 느슨하게 (1m 에 2px). 화면 궤적만으로 잘 정해진 영상은 거의 그대로 남고, 공 바로 뒤에서 찍어 안 정해지던 영상만 움직인다 */
const WEIGHT = 2;
/** 닿은 순간을 넣으면 화면 오차가 이보다 커지면 (px, 또는 원래의 배수) 잘못 찾은 것이다 */
const WORSE_PX = 1.2;
const WORSE = 2.2;
/** 화면 오차가 이 배수 안에서 비슷하면 더 이른 꺾임을 고른다 */
const SAME = 1.15;

/** 화면에서 골대 안인지 (여유 = pad px), 기둥·크로스바까지의 거리 */
function inGoal(q: [number, number][], u: number, v: number, pad: number): { inside: boolean; frame: number } {
  let inside = true;
  let frame = Infinity;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = q[i];
    const [cx, cy] = q[(i + 1) % 4];
    const L = Math.hypot(cx - ax, cy - ay) || 1;
    // 모서리 순서(왼쪽 아래 → 오른쪽 아래 → 오른쪽 위 → 왼쪽 위)는 화면에서 반시계 방향
    if (((cx - ax) * (v - ay) - (cy - ay) * (u - ax)) / L > pad) inside = false;
    if (i === 0) continue; // 땅
    const k = Math.max(0, Math.min(1, ((u - ax) * (cx - ax) + (v - ay) * (cy - ay)) / (L * L)));
    frame = Math.min(frame, Math.hypot(u - ax - k * (cx - ax), v - ay - k * (cy - ay)));
  }
  return { inside, frame };
}

/**
 * 화면 궤적만으로 맞춘 비행(fit)에 골대에 닿은 순간을 더해 다시 맞춘다. 쓸 수 없으면 null.
 * raw = 추적기가 잡은 점 전부 (골망에 닿은 뒤까지), noise = 점 하나가 틀릴 수 있는 px,
 * range = 화면 궤적만으로 구한 속도가 틀릴 수 있는 폭 (km/h), given = 사람이 장면을 보고 적은 닿은 순간 (있으면 찾지 않고 그대로 쓴다)
 */
export function fitArrival(cam: Cam, fit: FitResult, raw: TrackPoint[], kind: GoalKind, ballM: number, noise: number, range: [number, number] | null = null, given: { t: number; at: HitAt } | null = null, weight = WEIGHT): { fit: FitResult; arrival: Arrival } | null {
  const D = Math.hypot(fit.P0[0], fit.P0[1]);
  const pts = raw.filter((p) => p.t > fit.tKick + 0.01);
  if (pts.length < 10) return null;
  const q = goalObject(kind).map((P) => cam.proj(P));
  const d = (cam.f * ballM) / cam.depth([0, 0, 1]);
  // 원근 때문에 휘는 것은 꺾임이 아니다 → 맞춘 비행에서 벗어난 양만 놓고 본다
  const at = (t: number) => cam.proj(positionAt(fit, t));
  const rel = pts.map((p) => {
    const m = at(p.t);
    return { ...p, u: p.u - m[0], v: p.v - m[1] };
  });
  const last = fit.used[fit.used.length - 1].t;
  /** 본 맞춤이 쓴 점 + 그 뒤로 닿기 전까지의 점 */
  const upTo = (t: number): Obs[] => [...fit.used.filter((o) => o.t <= t), ...pts.filter((p) => p.t > last && p.t <= t).map((p) => ({ t: p.t, u: p.u, v: p.v }))];
  const tryAt = (t: number, y: number, w: number, only?: 'max') => {
    let obs = upTo(t);
    if (obs.length < 8) return null;
    const gate = { t, y, weight: w, only };
    let f = refitWithGate(cam, fit, obs, gate);
    const r = residualsPx(cam, f, obs);
    const lim = Math.max(4 * noise, 4 * [...r].sort((a, b) => a - b)[r.length >> 1]);
    const keep = obs.filter((_, i) => r[i] <= lim);
    if (keep.length < obs.length && keep.length >= 8) {
      obs = keep;
      f = refitWithGate(cam, fit, obs, gate);
    }
    return f;
  };
  if (given) {
    const f = tryAt(given.t, given.at === 'frame' ? 0 : NET_DEPTH[kind], weight);
    const [u, v] = f ? cam.proj(positionAt(f, given.t)) : [0, 0];
    return f && { fit: f, arrival: { ...given, u, v } };
  }
  const okRms = Math.max(WORSE_PX, WORSE * fit.rmsPx);

  const breaks = findBreaks(rel, fit.tKick + 0.3, noise);
  let best: { fit: FitResult; arrival: Arrival } | null = null;
  for (const b of breaks) {
    if (b.score < MIN_SCORE || breaks.some((o) => Math.abs(o.t - b.t) < PEAK && o.score > b.score)) continue;
    const [, y, z] = positionAt(fit, b.t);
    if (Math.abs(y) > FAR * D) continue;
    const m = at(b.t);
    const [u, v] = [b.u + m[0], b.v + m[1]];
    const g = inGoal(q, u, v, d);
    if (!g.inside) continue;
    const where = g.frame < 0.8 * d ? 'frame' : 'net';
    const lift = b.after[1] - b.before[1];
    if (where === 'net' && z < LOW && lift < 0) continue;
    const f = tryAt(b.t, where === 'frame' ? 0 : NET_DEPTH[kind], PIN);
    if (!f || f.rmsPx > okRms) continue;
    // 화면 궤적만으로 구한 속도가 틀릴 수 있는 폭을 벗어나면 땅에 튄 것이나 잠깐 흔들린 것을 잡은 것이다
    if (range && (f.speedKmh < range[0] || f.speedKmh > range[1])) continue;
    // 골망에서 떨어져 땅에 닿을 때도 꺾인다 → 그 순간까지의 비행이 화면과 가장 잘 맞는 것, 비슷하면 이른 것
    if (!best || f.rmsPx < best.fit.rmsPx / SAME) best = { fit: f, arrival: { t: b.t, u, v, at: where } };
  }
  if (best) {
    const { t, at: where } = best.arrival;
    return { ...best, fit: tryAt(t, where === 'frame' ? 0 : NET_DEPTH[kind], weight) ?? best.fit };
  }

  // 닿는 순간을 못 봤어도, 골대 안에서 아직 날고 있는 공은 골망보다 앞에 있다
  const end = rel.filter((p) => p.t <= last + 0.25 && Math.hypot(p.u, p.v) < 6 * noise + 0.5 * d).pop();
  if (!end) return null;
  const m = at(end.t);
  const [u, v] = [end.u + m[0], end.v + m[1]];
  if (!inGoal(q, u, v, 0).inside || positionAt(fit, end.t)[1] <= NET_MAX || positionAt(fit, end.t)[1] > FAR * D) return null;
  const f = tryAt(end.t, NET_MAX, weight, 'max');
  return f && f.rmsPx <= okRms && (!range || (f.speedKmh >= range[0] && f.speedKmh <= range[1])) ? { fit: f, arrival: { t: end.t, u, v, at: 'before' } } : null;
}
