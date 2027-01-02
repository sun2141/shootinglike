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
  /** 브라우저 기종은 촬영 기기를 증명하지 못한다. */
  inferred?: boolean;
  lensModel?: string | null;
  reencoded?: boolean;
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
  /** measured: 이 폰으로 잰 값 · near: 잰 값이지만 해상도·fps 설정이 다름 · meta: 영상에 적힌 렌즈(0.5배·망원) · crop: 옆이 잘린 영상 · default: 보통 폰 */
  basis: 'measured' | 'near' | 'meta' | 'crop' | 'default';
  prior?: FocalPrior;
  /** 잰 값이 있지만 이 폰으로 찍었는지 영상만으로는 모름 → 사람이 '같은 폰·렌즈·배율이에요' 를 누르면 쓴다 */
  ask?: FocalPrior;
}

export function lensKey(c: CaptureInfo | null, w: number, h: number): LensKey {
  return {
    model: c && !c.reencoded ? c.model : null,
    focal35mm: c?.reencoded ? null : c?.focal35mm ?? null,
    inferred: c?.modelSource === 'browser',
    lensModel: c?.reencoded ? null : c?.lensModel?.trim().toLowerCase() || null,
    reencoded: !!c?.reencoded,
    long: Math.max(w, h),
    short: Math.min(w, h),
    fps: c?.container.fps ?? null,
  };
}

const sameLens = (a: LensKey, b: LensKey) => (a.focal35mm && b.focal35mm ? Math.abs(a.focal35mm / b.focal35mm - 1) < 0.04 : null);
const sameShape = (a: LensKey, b: LensKey) => Math.abs(a.long / a.short / (b.long / b.short) - 1) < 0.02;
const sameMode = (a: LensKey, b: LensKey) => a.long === b.long && (!a.fps || !b.fps || Math.abs(a.fps / b.fps - 1) < 0.2);

/** 기록만으로는 같은 폰·렌즈로 보이는가. 렌즈 정보가 없는 폰은 잰 화각으로 가린다: 설정만 바꾸면 몇 %, 0.5배·망원은 훨씬 크게 다르다 */
const sameSetup = (a: LensKey & { ratio: number }, b: LensKey & { ratio: number }) =>
  a.model === b.model &&
  (a.lensModel ?? null) === (b.lensModel ?? null) &&
  (a.focal35mm || b.focal35mm ? sameLens(a, b) === true : true) &&
  Math.abs(a.ratio / b.ratio - 1) < 0.1;

/** 영상에 적힌 35mm 환산 값이 기본 렌즈가 아닐 때(0.5배·망원)만 쓴다. 기본 렌즈는 폰마다 보정으로 잘리는 정도가 달라 어림값을 유지한다 */
export function priorFromFile(k: LensKey): FocalPrior | null {
  const f = k.focal35mm;
  if (!f || (f >= 20 && f <= 35)) return null;
  // 36×24 사진의 대각선 43.27mm → 16:9 그림의 가로는 4:3 사진 가로(대각선의 0.8)와 같다. 손떨림 보정으로 7% 안팎 더 잘린다
  const ratio = (f / (43.27 * 0.8)) * 1.07;
  return ratio > 0.3 && ratio < 2.5 ? { ratio, sigma: 0.08 * ratio } : null;
}

/** 보통 폰(1배 렌즈, 16:9)의 초점거리 / 긴 변. lib/rearview 의 기본값과 같다 */
const PHONE: FocalPrior = { ratio: 0.74, sigma: 0.08 };
const WIDE = 16 / 9;
/** 긴 변/짧은 변이 이보다 작으면 옆을 잘라 낸 영상으로 본다 (정사각형 1, 4:5 는 1.25, 4:3 은 1.33) */
const CROPPED = 1.7;

/**
 * 인스타처럼 옆을 잘라 낸 영상: 초점거리(px)는 그대로인데 긴 변만 짧아져서, 긴 변에 대한 비율이 그만큼 커진다.
 * 안 고치면 거리와 속도가 실제보다 작게 나온다(정사각형이면 약 0.6배). 짧은 변은 다 남았다고 보고, 더 잘렸거나
 * 처음부터 이 모양으로 찍었을 수 있어 범위를 넓게 둔다. 16:9 보다 긴 영상은 긴 변이 그대로라 고칠 것이 없다.
 */
export function cropPrior(k: LensKey): FocalPrior | null {
  const aspect = k.long / k.short;
  if (!(aspect < CROPPED)) return null;
  const full = priorFromFile(k) ?? PHONE;
  const ratio = (full.ratio * WIDE) / aspect;
  return { ratio, sigma: ratio * Math.hypot(full.sigma / full.ratio, 0.08) };
}

export function chooseLens(k: LensKey, profiles: LensProfile[]): LensChoice {
  let near: LensProfile | null = null;
  const uncertain: LensProfile[] = [];
  for (const p of profiles) {
    if (k.reencoded || p.reencoded || !sameShape(p, k) || sameLens(p, k) === false) continue;
    if (p.model && k.model && p.model !== k.model) continue;
    if (p.lensModel && k.lensModel && p.lensModel !== k.lensModel) continue;
    // 같은 폰이라도 초광각·망원·디지털 줌이 다를 수 있다.
    // 촬영 기종과 환산 초점거리가 양쪽 파일에서 일치해야 자동 적용한다.
    if (!k.model || !p.model || k.inferred || p.inferred || sameLens(p, k) !== true) {
      uncertain.push(p);
      continue;
    }
    if (sameMode(p, k) && p.fps && k.fps)
      return { basis: 'measured', prior: { ratio: p.ratio, sigma: p.sigma } };
    near ??= p;
  }
  if (near) return { basis: 'near', prior: { ratio: near.ratio, sigma: Math.max(near.sigma, 0.04) } };
  // 배율을 식별하지 못하면 최근 프로필 하나를 임의로 고르지 않는다.
  // 같은 폰·렌즈를 해상도나 fps 만 바꿔 여러 번 잰 것이면 설정이 같은 것, 없으면 최근 것을 묻는다.
  const first = uncertain[0];
  const ask = first && uncertain.every((p) => sameSetup(p, first)) ? uncertain.find((p) => sameMode(p, k) && p.fps && k.fps) ?? first : null;
  const crop = cropPrior(k);
  const file = priorFromFile(k);
  const base: LensChoice = crop ? { basis: 'crop', prior: crop } : file ? { basis: 'meta', prior: file } : { basis: 'default' };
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
  if (p.reencoded) return false;
  const rest = loadProfiles().filter((o) => !(
    o.model === p.model && o.focal35mm === p.focal35mm &&
    (!o.lensModel || o.lensModel === p.lensModel) && sameShape(o, p) && sameMode(o, p)
  ));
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
