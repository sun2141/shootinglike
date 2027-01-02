"use client";

/**
 * 내 기록 — 폰(localStorage)과 서버(회원만)를 잇는다.
 *
 * - 폰: "fk-best-freekick" = { kmh, at } (가입 안 해도 늘 저장, 이 기기만)
 * - 서버: /api/me/records (로그인한 사람만). 로그인 여부는 "kg-member" 표시로 기억해
 *   비회원은 서버에 아무것도 보내지 않는다.
 * - 로그인하면: 폰에 있던 최고 기록을 한 번 올리고, 서버 최고가 더 높으면 폰 최고도 그 값으로.
 */

const BEST_KEY = "fk-best-freekick";
export function bestKey(id = memberMark()) {
  return id ? BEST_KEY + ":" + id : BEST_KEY;
}
const MEMBER_KEY = "kg-member";

export type MyRecord = {
  id: string;
  kind: string;
  speedKmh: number;
  speedLo: number | null;
  speedHi: number | null;
  distM: number | null;
  elevDeg: number | null;
  grade: string | null;
  source: string;
  measuredAt: string;
};

export type RecordSummary = {
  memberId: string;
  best: MyRecord | null;
  records: MyRecord[];
  stats: { count: number; average: number | null; hasImported: boolean };
};

type LocalBest = { kmh: number; at?: number };

export function readLocalBest(id = memberMark()): LocalBest | null {
  try {
    const v = JSON.parse(localStorage.getItem(bestKey(id)) ?? "null");
    return v && Number(v.kmh) > 0 ? { kmh: Number(v.kmh), at: Number(v.at) || undefined } : null;
  } catch {
    return null;
  }
}

function writeLocalBest(id: string, b: LocalBest) {
  try {
    localStorage.setItem(bestKey(id), JSON.stringify(b));
  } catch {}
  memberListeners.forEach((l) => l());
}

/** 로그인한 회원 id (이 기기에서 마지막으로 확인한 것) */
export function memberMark(): string | null {
  try {
    return localStorage.getItem(MEMBER_KEY);
  } catch {
    return null;
  }
}

export function setMemberMark(id: string | null) {
  try {
    if (id) localStorage.setItem(MEMBER_KEY, id);
    else localStorage.removeItem(MEMBER_KEY);
  } catch {}
  if (id) document.documentElement.dataset.member = "1";
  else delete document.documentElement.dataset.member;
  memberListeners.forEach((l) => l());
}

const memberListeners = new Set<() => void>();
export function subscribeMember(cb: () => void) {
  memberListeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== MEMBER_KEY && e.key !== null) return;
    if (memberMark()) document.documentElement.dataset.member = "1";
    else delete document.documentElement.dataset.member;
    cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    memberListeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

/** 영상 하나(같은 킥)의 측정. 점을 고쳐 다시 재도 그대로 쓴다. prior: 이 킥을 넣기 직전의 이 폰 최고 기록 (원문) */
export type Attempt = { clientKey: string; measuredAt: number; prior: string | null };

const bestOwner = (raw: string | null): string | undefined => JSON.parse(raw ?? "null")?.clientKey;

/** 이 폰의 최고 기록에 반영. 점을 고쳐 속도가 낮아지면 이 킥 직전의 최고 기록과 다시 비교한다 */
export function keepLocalBest(id: string | null, kick: Attempt, kmh: number): { prev: number | null; isNew: boolean } {
  let prev: number | null = null;
  try {
    const key = bestKey(id);
    const raw = localStorage.getItem(key);
    if (bestOwner(raw) !== kick.clientKey) kick.prior = raw;
    prev = Number(JSON.parse(kick.prior ?? "null")?.kmh) || null;
    if (!prev || kmh > prev) localStorage.setItem(key, JSON.stringify({ kmh, at: kick.measuredAt, clientKey: kick.clientKey }));
    else if (kick.prior) localStorage.setItem(key, kick.prior);
  } catch {}
  return { prev, isNew: !prev || kmh > prev };
}

/** 다시 재니 기록으로 칠 수 없을 때: 이 폰의 최고가 이 킥이면 직전 최고로 되돌린다 */
export function dropLocalBest(id: string | null, kick: Attempt) {
  try {
    const key = bestKey(id);
    if (bestOwner(localStorage.getItem(key)) !== kick.clientKey) return;
    if (kick.prior) localStorage.setItem(key, kick.prior);
    else localStorage.removeItem(key);
  } catch {}
}

export const newRecordKey = () => `fk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * 저장 결과. 'saved' 일 때만 화면에 '저장됨' 을 보여 준다.
 * guest: 비회원이라 보내지 않음 · login: 로그인이 풀림 · account: 화면을 연 뒤 다른 계정으로 바뀜 · failed: 연결 등
 */
export type SaveState = "saved" | "guest" | "login" | "account" | "failed";

async function post(memberId: string, body: Record<string, unknown>): Promise<SaveState> {
  return saveState(memberId, await fetch("/api/me/records", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, memberId }),
  }));
}

function saveState(memberId: string, res: Response): SaveState {
  if (res.ok) return "saved";
  if (res.status === 409) return "account";
  if (res.status !== 401) return "failed";
  if (memberMark() === memberId) setMemberMark(null);
  return "login";
}

export type FreekickRecord = {
  speedKmh: number;
  speedRange: [number, number] | null;
  distanceM: number | null;
  elevDeg: number | null;
  grade: string;
  clientKey: string;
  measuredAt: number;
};

/**
 * 측정 하나를 서버에 저장 (회원일 때만).
 * memberId 는 측정 화면을 열 때의 회원이다. 그 사이 다른 탭에서 계정이 바뀌었으면 보내지 않는다.
 * 같은 clientKey 로 다시 부르면 한 번만 저장된다 ('다시 저장').
 */
export async function saveFreekickRecord(memberId: string | null, r: FreekickRecord): Promise<SaveState> {
  if (!memberId) return "guest";
  const now = memberMark();
  if (now !== memberId) return now ? "account" : "login";
  try {
    return await post(memberId, {
      kind: "freekick",
      speedKmh: r.speedKmh,
      speedLo: r.speedRange?.[0] ?? null,
      speedHi: r.speedRange?.[1] ?? null,
      distM: r.distanceM,
      elevDeg: r.elevDeg,
      grade: r.grade,
      clientKey: r.clientKey,
      measuredAt: r.measuredAt,
    });
  } catch {
    return "failed";
  }
}

/** 다시 재니 기록으로 칠 수 없을 때: 같은 킥으로 전에 저장한 서버 기록을 지운다 (없으면 그대로 'saved') */
export async function dropFreekickRecord(memberId: string | null, clientKey: string): Promise<SaveState> {
  if (!memberId) return "guest";
  const now = memberMark();
  if (now !== memberId) return now ? "account" : "login";
  try {
    return saveState(memberId, await fetch(`/api/me/records?${new URLSearchParams({ key: clientKey, memberId })}`, { method: "DELETE" }));
  } catch {
    return "failed";
  }
}

/** 서버 기록 하나 지우기. 이 폰의 최고 기록이 바로 그 기록이면 남은 서버 최고로 내린다. */
export async function deleteMyRecord(memberId: string, rec: MyRecord): Promise<RecordSummary | null> {
  try {
    const res = await fetch(`/api/me/records?id=${encodeURIComponent(rec.id)}`, { method: "DELETE" });
    if (!res.ok) return null;
    const local = readLocalBest(memberId);
    const wasBest = !!local && local.kmh <= Math.round(rec.speedKmh);
    if (wasBest) localStorage.removeItem(bestKey(memberId));
    return await syncMyRecords(); // 서버 최고가 있으면 폰 최고도 다시 채운다
  } catch {
    return null;
  }
}

/** 탈퇴: 이 폰에 남아 있는 그 계정의 기록도 지운다 */
export function forgetMember(memberId: string) {
  try {
    localStorage.removeItem(bestKey(memberId));
    localStorage.removeItem(bestKey(memberId) + ":pending");
  } catch {}
  if (memberMark() === memberId) setMemberMark(null);
}

/* 비회원 결과 화면의 '이 폰의 최고 기록을 계정에 저장할까요?' — '나중에' 를 누르면 최고가 바뀔 때까지 묻지 않는다 */
const LATER_KEY = "kg-save-later";
export function askToSave(bestKmh: number) {
  try {
    return Number(localStorage.getItem(LATER_KEY)) !== bestKmh;
  } catch {
    return false;
  }
}
export function saveLater(bestKmh: number) {
  try {
    localStorage.setItem(LATER_KEY, String(bestKmh));
  } catch {}
}

/**
 * 폰 최고 기록 ↔ 서버. 회원이 아니면 아무것도 안 한다.
 * 돌려주는 값: 서버의 { best, records } (불러오지 못하면 null)
 * measuring: 지금 재고 있는 킥. 서버 답을 기다리는 사이 이 킥이 폰 최고가 됐으면, 서버 최고를 그 직전 최고로 기억해 둔다
 *            (아직 이 킥을 서버에 보내기 전에만 넘긴다)
 */
export async function syncMyRecords(measuring?: () => Attempt | null): Promise<RecordSummary | null> {
  const memberId = memberMark();
  if (!memberId) return null;
  try {
    // 비회원 최고 기록은 처음 연결한 계정에만 이전한다.
    const pending = bestKey(memberId) + ":pending";
    const rawGuest = localStorage.getItem(BEST_KEY);
    if (rawGuest && !localStorage.getItem(pending) && readLocalBest(null)) {
      localStorage.setItem(pending, rawGuest);
      if (localStorage.getItem(BEST_KEY) === rawGuest) localStorage.removeItem(BEST_KEY);
    }
    const rawPending = localStorage.getItem(pending);
    const guest = rawPending ? JSON.parse(rawPending) as LocalBest : null;
    if (guest) {
      const saved = await post(memberId, {
        kind: "freekick", speedKmh: guest.kmh, clientKey: `device-best-${guest.at ?? guest.kmh}`,
        source: "device-best", measuredAt: guest.at ?? Date.now(),
      });
      if (saved === "saved" && localStorage.getItem(pending) === rawPending) {
        localStorage.removeItem(pending);
      }
    }
    if (memberMark() !== memberId) return null;
    const res = await fetch("/api/me/records", { cache: "no-store" });
    if (res.status === 401 && memberMark() === memberId) {
      setMemberMark(null);
      return null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as RecordSummary;
    if (memberMark() !== memberId || data.memberId !== memberId) return null;
    const serverBest = data.best ? Math.round(data.best.speedKmh) : 0;
    if (data.best) {
      const top: LocalBest = { kmh: serverBest, at: Date.parse(data.best.measuredAt) || Date.now() };
      const kick = measuring?.();
      // 기다리는 동안 새로 잰 값이 들어왔을 수 있어 지금 값과 견준다
      if (serverBest > (readLocalBest(memberId)?.kmh ?? 0)) writeLocalBest(memberId, top);
      else if (kick && bestOwner(localStorage.getItem(bestKey(memberId))) === kick.clientKey && serverBest > (Number(JSON.parse(kick.prior ?? "null")?.kmh) || 0)) kick.prior = JSON.stringify(top);
    }
    return data;
  } catch {
    return null;
  }
}
