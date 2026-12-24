/**
 * 내 폰 화각 기억하기 — '내 폰 확인'(/phone-check)에서 잰 값을 이 기기(localStorage)에만 두고,
 * 같은 폰·같은 렌즈로 찍은 프리킥 영상에 자동으로 쓴다. 서버로 보내지 않는다.
 */
import type { CaptureInfo } from '../capture-info';

const KEY = 'fk-lens-profiles';
const MAX = 8;

/** 어떤 폰·렌즈·영상 설정인가 (영상 파일에서 읽은 것) */
export interface LensKey {
  model: string | null;
  focal35mm: number | null;
  /** 영상 긴 변·짧은 변 (px) */
  long: number;
  short: number;
  fps: number | null;
}
export interface LensProfile extends LensKey {
  /** 초점거리 / 영상 긴 변 */
  ratio: number;
  sigma: number;
  at: number;
}
export interface FocalPrior {
  ratio: number;
  sigma: number;
}
export interface LensChoice {
  /** measured: 이 폰으로 잰 값 · near: 잰 값이지만 해상도·fps 설정이 다름 · meta: 영상에 적힌 렌즈(0.5배·망원) · default: 보통 폰 */
  basis: 'measured' | 'near' | 'meta' | 'default';
  prior?: FocalPrior;
  /** 잰 값이 있지만 이 폰으로 찍었는지 영상만으로는 모름 → 사람이 '이 폰으로 찍었어요' 를 누르면 쓴다 */
  ask?: FocalPrior;
}

export function lensKey(c: CaptureInfo | null, w: number, h: number): LensKey {
  return {
    model: c && !c.reencoded ? c.model : null,
    focal35mm: c?.focal35mm ?? null,
    long: Math.max(w, h),
    short: Math.min(w, h),
    fps: c?.container.fps ?? null,
  };
}

const sameLens = (a: LensKey, b: LensKey) => (a.focal35mm && b.focal35mm ? Math.abs(a.focal35mm / b.focal35mm - 1) < 0.04 : null);
const sameShape = (a: LensKey, b: LensKey) => Math.abs(a.long / a.short / (b.long / b.short) - 1) < 0.02;
const sameMode = (a: LensKey, b: LensKey) => a.long === b.long && (!a.fps || !b.fps || Math.abs(a.fps / b.fps - 1) < 0.2);

/** 영상에 적힌 35mm 환산 값이 기본 렌즈가 아닐 때(0.5배·망원)만 쓴다. 기본 렌즈는 폰마다 보정으로 잘리는 정도가 달라 어림값을 유지한다 */
export function priorFromFile(k: LensKey): FocalPrior | null {
  const f = k.focal35mm;
  if (!f || (f >= 20 && f <= 35)) return null;
  // 36×24 사진의 대각선 43.27mm → 16:9 그림의 가로는 4:3 사진 가로(대각선의 0.8)와 같다. 손떨림 보정으로 7% 안팎 더 잘린다
  const ratio = (f / (43.27 * 0.8)) * 1.07;
  return ratio > 0.3 && ratio < 2.5 ? { ratio, sigma: 0.08 * ratio } : null;
}

export function chooseLens(k: LensKey, profiles: LensProfile[]): LensChoice {
  let near: LensProfile | null = null;
  let ask: LensProfile | null = null;
  for (const p of profiles) {
    if (!sameShape(p, k) || sameLens(p, k) === false) continue;
    if (p.model && k.model) {
      if (p.model !== k.model) continue;
      // 한쪽에만 렌즈가 적혀 있으면 다른 배율일 수 있다
      if (sameLens(p, k) === null && (p.focal35mm || k.focal35mm)) ask ??= p;
      else if (sameMode(p, k)) return { basis: 'measured', prior: { ratio: p.ratio, sigma: p.sigma } };
      else near ??= p;
    } else ask ??= p;
  }
  if (near) return { basis: 'near', prior: { ratio: near.ratio, sigma: Math.max(near.sigma, 0.04) } };
  const file = priorFromFile(k);
  const base: LensChoice = file ? { basis: 'meta', prior: file } : { basis: 'default' };
  if (ask) base.ask = { ratio: ask.ratio, sigma: sameMode(ask, k) ? ask.sigma : Math.max(ask.sigma, 0.04) };
  return base;
}

export function loadProfiles(): LensProfile[] {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(a) ? a.filter((p) => p && p.ratio > 0.2 && p.ratio < 3 && p.sigma > 0 && p.long > 0 && p.short > 0) : [];
  } catch {
    return [];
  }
}

/** 같은 폰·렌즈·설정이면 새로 잰 값으로 바꾼다 (최근 것이 앞) */
export function saveProfile(p: LensProfile): boolean {
  const rest = loadProfiles().filter((o) => !(o.model === p.model && o.focal35mm === p.focal35mm && sameShape(o, p) && sameMode(o, p)));
  try {
    localStorage.setItem(KEY, JSON.stringify([p, ...rest].slice(0, MAX)));
    return true;
  } catch {
    return false;
  }
}

export function clearProfiles(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

/** 가로로 보이는 각도 (사람에게 보여 주는 값) */
export const fovDeg = (ratio: number) => (2 * Math.atan(0.5 / ratio) * 180) / Math.PI;
