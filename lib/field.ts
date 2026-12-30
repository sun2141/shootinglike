/**
 * 현장 스피드건 기록 — 스피드건 숫자와 같은 킥을 찍은 영상의 앱 측정값을 짝지어 견준다.
 * 폰(localStorage)에 먼저 적고 신호가 있을 때 서버(RefautoState `field:<id>`)와 맞춘다 → 현장에서 인터넷이 끊겨도 된다.
 * 영상은 올리지 않는다. 서버에는 숫자와 공 궤적 좌표만 남는다.
 */
import type { GoalKind } from "./rearview/camera";
import type { Methods } from "./rearview/method";

export const FIELD_KEY = "field:";
/** 스피드건과 이만큼 안이면 맞은 것으로 본다 (손촬영 테스트·실험실과 같은 기준) */
export const OK_ERR = 0.07;
/** 이 정도 모이면 평균 치우침을 믿을 만하다 */
export const TARGET_N = 20;
export const MPH = 1.609344;

export type AppResult = {
  /** 못 쟀으면 null */
  kmh: number | null;
  lo: number | null;
  hi: number | null;
  grade: string;
  distM: number | null;
  elevDeg: number | null;
  noGoal: boolean;
  why: string | null;
  at: string;
  /** 방법마다의 속도 — flight: 궤적만, arrival: 골망·골대에 닿은 순간까지 (못 찾았으면 null). 2026-12-30 전 기록에는 없다 (그때 값은 flight) */
  by?: { used: "flight" | "arrival"; flight: number; arrival: number | null; hitS: number | null } | null;
};
export function byMethod(m: Methods | null | undefined, tKick: number | null): AppResult["by"] {
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return m ? { used: m.used, flight: r1(m.flight.kmh), arrival: m.arrival && r1(m.arrival.kmh), hitS: m.hit && tKick !== null ? Math.round((m.hit.t - tKick) * 1000) / 1000 : null } : null;
}
/** 다른 AI 가 직접 계산해 볼 수 있는 좌표 */
export type Shot = {
  w: number;
  h: number;
  fps: number | null;
  /** 초점거리 / 긴 변 과 그 오차 */
  focal: { ratio: number; sigma: number };
  ballM: number;
  /** 멈춘 공: 중심과 지름 (px) */
  ball: [number, number, number];
  goalKind: GoalKind;
  /** 왼쪽 아래, 오른쪽 아래, 오른쪽 위, 왼쪽 위. 안 보이면 null */
  goal: ([number, number] | null)[];
  /** 찬 순간부터의 시각(초), x, y */
  track: [number, number, number][];
};
export type Kick = {
  id: string;
  /** 숫자를 넣은 시각 */
  at: string;
  /** 스피드건 (km/h). 못 읽었으면 null */
  gun: number | null;
  app?: AppResult | null;
  /** 골대를 쓰지 않고 한 번 더 잰 값 (앱 안의 다른 계산법) */
  alt?: number | null;
  /** 다른 AI 가 같은 좌표로 계산한 값 */
  ai?: { who: string; kmh: number } | null;
  shot?: Shot | null;
  video?: { name: string; at: string | null } | null;
  /** 비교에서 뺌 (스피드건이 다른 것을 쟀을 때 등) */
  out?: boolean;
  del?: boolean;
  /** 마지막으로 고친 시각 (ms) — 기기끼리 합칠 때 새것이 이긴다 */
  u: number;
};
export type Session = {
  id: string;
  title: string;
  at: string;
  gun: string;
  unit: "kmh" | "mph";
  /** line: 스피드건이 공 바로 뒤나 골대 쪽 (공 길과 나란히) · side: 비스듬히 → 낮게 나오므로 전체 정확도에는 안 넣는다 */
  aim: "line" | "side";
  goalKind: GoalKind;
  ball: "5" | "4" | "3";
  /** 연습: 실제 기록 목록·전체 정확도·할 일에 넣지 않는다 */
  practice?: boolean;
  kicks: Kick[];
  del?: boolean;
  u: number;
};

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6).padEnd(4, "0");
export const liveKicks = (s: Session) => s.kicks.filter((k) => !k.del).sort((a, b) => (a.at < b.at ? -1 : 1));

/** 두 기기의 같은 기록 합치기: 킥마다, 설정은 통째로 나중에 고친 것이 이긴다 */
export function mergeSession(a: Session, b: Session): Session {
  const top = b.u > a.u ? b : a;
  const by = new Map<string, Kick>();
  for (const k of [...a.kicks, ...b.kicks]) {
    const o = by.get(k.id);
    if (!o || k.u > o.u) by.set(k.id, k);
  }
  return { ...top, kicks: [...by.values()].sort((x, y) => (x.at < y.at ? -1 : 1)) };
}
export function mergeAll(a: Session[], b: Session[]): Session[] {
  const by = new Map(a.map((s) => [s.id, s]));
  for (const s of b) by.set(s.id, by.has(s.id) ? mergeSession(by.get(s.id)!, s) : s);
  return [...by.values()].sort((x, y) => (x.at < y.at ? 1 : -1));
}

/** 앱 ÷ 스피드건 − 1. 견줄 수 없으면 null */
export function errOf(k: Kick): number | null {
  return !k.del && !k.out && k.gun && k.app?.kmh ? k.app.kmh / k.gun - 1 : null;
}
export type Pair = { gun: number; app: number; err: number; id: string; rough: boolean };
export type FieldStats = {
  n: number;
  /** 평균 치우침 (+면 앱이 빠르게) */
  bias: number | null;
  /** 평균 치우침의 오차 (95%) */
  biasErr: number | null;
  median: number | null;
  within: number;
  /** 영상을 쟀지만 앱이 속도를 못 낸 킥 */
  failed: number;
  /** 스피드건 숫자는 있는데 아직 영상을 안 잰 킥 */
  waiting: number;
  pairs: Pair[];
};
export function statsOf(kicks: Kick[]): FieldStats {
  const live = kicks.filter((k) => !k.del && !k.out);
  const pairs = live.flatMap((k): Pair[] => {
    const err = errOf(k);
    return err === null ? [] : [{ gun: k.gun!, app: k.app!.kmh!, err, id: k.id, rough: k.app!.grade === "rough" }];
  });
  const n = pairs.length;
  const bias = n ? pairs.reduce((s, p) => s + p.err, 0) / n : null;
  const sd = n > 2 ? Math.sqrt(pairs.reduce((s, p) => s + (p.err - bias!) ** 2, 0) / (n - 1)) : null;
  const abs = pairs.map((p) => Math.abs(p.err)).sort((a, b) => a - b);
  return {
    n,
    bias,
    biasErr: sd === null ? null : (2 * sd) / Math.sqrt(n),
    median: n ? (abs[(n - 1) >> 1] + abs[n >> 1]) / 2 : null,
    within: abs.filter((e) => e <= OK_ERR).length,
    failed: live.filter((k) => k.app && !k.app.kmh).length,
    waiting: live.filter((k) => k.gun && !k.app).length,
    pairs,
  };
}
export type MethodId = "arrival" | "flight" | "noGoal";
export const METHOD_KO: Record<MethodId, string> = { arrival: "골망에 닿는 시간까지", flight: "공 궤적만 (전 방법)", noGoal: "골대 없이 공 크기로" };
/** 방법을 가리는 데 이만큼은 모여야 한다 */
export const METHOD_N = 10;
export type MethodStats = {
  /** 견준 킥 수 — 방법마다 같은 킥이다 */
  n: number;
  /** 평균 오차가 작은 것부터 */
  rows: { id: MethodId; mean: number; bias: number; within: number }[];
  /** 차이가 우연이라고 보기 어려울 때만. 아니면 null */
  best: MethodId | null;
};
/** 같은 킥에서 방법끼리 견준다. 닿는 시간을 못 쓴 킥은 두 방법의 값이 같아서 뺀다 */
export function methodStats(kicks: Kick[]): MethodStats {
  const ks = kicks.filter((k) => !k.del && !k.out && k.gun && k.app?.kmh && k.app.by?.arrival);
  const val = (k: Kick, id: MethodId) => (id === "noGoal" ? k.alt : k.app!.by![id]);
  // 골대 없이 잰 값은 사람이 따로 눌러야 생긴다 → 모든 킥에 있을 때만 함께 견준다
  const ids: MethodId[] = ["arrival", "flight", ...(ks.length && ks.every((k) => k.alt) ? (["noGoal"] as const) : [])];
  const errs = new Map(ids.map((id) => [id, ks.map((k) => val(k, id)! / k.gun! - 1)]));
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  if (!ks.length) return { n: 0, rows: [], best: null };
  const rows = ids
    .map((id) => ({ id, mean: avg(errs.get(id)!.map(Math.abs)), bias: avg(errs.get(id)!), within: errs.get(id)!.filter((e) => Math.abs(e) <= OK_ERR).length }))
    .sort((a, b) => a.mean - b.mean);
  // 킥마다 두 방법의 오차 차이: 평균이 그 오차(95%)보다 커야 한쪽이 낫다고 한다
  const wins = rows.slice(1).every((r) => {
    const d = ks.map((_, i) => Math.abs(errs.get(r.id)![i]) - Math.abs(errs.get(rows[0].id)![i]));
    const m = avg(d);
    return m > 2 * Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / (d.length - 1) / d.length);
  });
  return { n: ks.length, rows, best: ks.length >= METHOD_N && wins ? rows[0].id : null };
}
export const overallMethods = (all: Session[]) => methodStats(sessionsOf(all, false).filter((s) => s.aim === "line").flatMap((s) => s.kicks));
/** 지우지 않은 실제 기록 / 연습 기록 */
export const sessionsOf = (all: Session[], practice: boolean) => all.filter((s) => !s.del && !!s.practice === practice);
export const fieldHome = (practice?: boolean) => (practice ? { href: "/admin/field/practice", back: "연습 기록" } : { href: "/admin/field", back: "현장 기록" });
/** 전체 정확도: 실제 기록 가운데 스피드건을 공 길과 나란히 놓고 잰 것만 */
export const overall = (all: Session[]) => statsOf(sessionsOf(all, false).filter((s) => s.aim === "line").flatMap((s) => s.kicks));

const p1 = (x: number) => `${Math.abs(x * 100).toFixed(1)}%`;
/** 결론 한 줄. 치우침이 흩어짐보다 작으면 치우쳤다고 말하지 않는다 */
export function verdict(s: FieldStats): string {
  if (!s.n) return s.waiting ? "영상을 고르면 스피드건과 견줘 드려요." : "아직 견줄 킥이 없어요.";
  if (s.n < 5) return `아직 ${s.n}개뿐이라 결론을 내기 일러요.`;
  const b = s.bias!;
  if (s.biasErr !== null && Math.abs(b) > s.biasErr && Math.abs(b) >= 0.01) return `앱이 스피드건보다 평균 ${p1(b)} ${b > 0 ? "빠르게" : "느리게"} 나와요.`;
  return "앱이 한쪽으로 치우쳤다고 볼 근거는 아직 없어요.";
}

/**
 * 찍은 시각으로 영상과 킥 짝짓기. 찬 뒤에 숫자를 넣으므로, 앞 킥의 숫자와 이 킥의 숫자 사이에 찍은 영상 가운데 마지막 것이 이 킥이다.
 * 찍은 폰의 시계가 조금 빠르면 모든 영상이 한 칸씩 밀려 엉뚱한 킥과 짝지어진다 → 시계 차이를 몇 가지로 놓아 보고 가장 많이 짝지어지는 것을 쓴다.
 * 짝이 없는 영상은 돌려주지 않는다.
 */
const SKEWS = [0, 3_000, 6_000, 10_000];
const MAX_WAIT = 10 * 60_000;
export function matchVideos(kicks: Kick[], videos: { i: number; at: number }[]): Map<string, number> {
  const ks = kicks.filter((x) => !x.del).map((k) => ({ id: k.id, t: Date.parse(k.at) })).sort((a, b) => a.t - b.t);
  let best = new Map<string, number>();
  for (const skew of SKEWS) {
    const out = new Map<string, number>();
    ks.forEach((k, i) => {
      const from = Math.max(ks[i - 1]?.t ?? -Infinity, k.t - MAX_WAIT) + skew;
      const v = videos.filter((x) => x.at > from && x.at <= k.t + skew).sort((a, b) => b.at - a.at)[0];
      if (v) out.set(k.id, v.i);
    });
    if (out.size > best.size) best = out;
  }
  return best;
}

// ------------------------------------------------------------ 서버가 받을 때 검사
const n = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);
const iso = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
const GOAL_KINDS: GoalKind[] = ["adult", "youth", "futsal"];
export const SESSION_ID = /^[a-z0-9]{6,24}$/;
const MAX_KICKS = 300;

function cleanShot(v: unknown): Shot | null {
  const o = v as Shot | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.track) || !Array.isArray(o.goal) || !Array.isArray(o.ball)) return null;
  const px = (a: unknown, len: number) => (Array.isArray(a) && a.length === len && a.every((x) => n(x, -20000, 20000) !== null) ? (a as number[]) : null);
  const ball = px(o.ball, 3);
  const w = n(o.w, 1, 8000), h = n(o.h, 1, 8000), ratio = n(o.focal?.ratio, 0.2, 3), sigma = n(o.focal?.sigma, 0, 1), ballM = n(o.ballM, 0.1, 0.3);
  if (!ball || !w || !h || !ratio || sigma === null || !ballM) return null;
  return {
    w, h, ballM, fps: n(o.fps, 1, 1000), focal: { ratio, sigma }, ball: ball as [number, number, number],
    goalKind: GOAL_KINDS.includes(o.goalKind) ? o.goalKind : "adult",
    goal: o.goal.slice(0, 4).map((p) => px(p, 2) as [number, number] | null),
    track: o.track.slice(0, 120).flatMap((p) => (px(p, 3) ? [p] : [])),
  };
}
function cleanBy(v: unknown): AppResult["by"] {
  const o = v as NonNullable<AppResult["by"]> | null;
  const flight = n(o?.flight, 1, 400);
  return o && flight ? { used: o.used === "arrival" ? "arrival" : "flight", flight, arrival: n(o.arrival, 1, 400), hitS: n(o.hitS, 0, 10) } : null;
}
function cleanKick(v: unknown): Kick | null {
  const o = v as Kick | null;
  if (!o || typeof o !== "object" || !SESSION_ID.test(String(o.id))) return null;
  const at = iso(o.at), u = n(o.u, 0, 1e14);
  if (!at || u === null) return null;
  const a = o.app;
  const who = s(o.ai?.who, 20), aiKmh = n(o.ai?.kmh, 5, 250);
  return {
    id: o.id, at, u, gun: n(o.gun, 5, 250), out: o.out === true, del: o.del === true, alt: n(o.alt, 1, 400),
    app: a && typeof a === "object" ? { kmh: n(a.kmh, 1, 400), lo: n(a.lo, 0, 500), hi: n(a.hi, 0, 500), grade: s(a.grade, 20) ?? "failed", distM: n(a.distM, 0, 200), elevDeg: n(a.elevDeg, -90, 90), noGoal: a.noGoal === true, by: cleanBy(a.by), why: s(a.why, 200), at: iso(a.at) ?? at } : null,
    ai: who && aiKmh ? { who, kmh: aiKmh } : null,
    shot: cleanShot(o.shot),
    video: o.video ? { name: s(o.video.name, 120) ?? "", at: iso(o.video.at) } : null,
  };
}
export function cleanSession(v: unknown): Session | null {
  const o = v as Session | null;
  if (!o || typeof o !== "object" || !SESSION_ID.test(String(o.id)) || !Array.isArray(o.kicks) || o.kicks.length > MAX_KICKS) return null;
  const at = iso(o.at), u = n(o.u, 0, 1e14);
  if (!at || u === null) return null;
  return {
    id: o.id, at, u, title: s(o.title, 60) ?? "", gun: s(o.gun, 60) ?? "", unit: o.unit === "mph" ? "mph" : "kmh", aim: o.aim === "side" ? "side" : "line",
    goalKind: GOAL_KINDS.includes(o.goalKind) ? o.goalKind : "adult", ball: o.ball === "4" || o.ball === "3" ? o.ball : "5", del: o.del === true, practice: o.practice === true,
    kicks: o.kicks.flatMap((k) => cleanKick(k) ?? []),
  };
}
