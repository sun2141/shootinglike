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
}

const newKey = () => `fk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

async function post(memberId: string, body: Record<string, unknown>) {
  const res = await fetch("/api/me/records", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, memberId }),
  });
  if (res.status === 401 && memberMark() === memberId) setMemberMark(null);
  return res.ok;
}

/** 측정 하나를 서버에 저장 (회원일 때만, 실패해도 조용히) */
export async function saveFreekickRecord(r: {
  speedKmh: number;
  speedRange: [number, number] | null;
  distanceM: number | null;
  elevDeg: number | null;
  grade: string;
}) {
  const memberId = memberMark();
  if (!memberId) return;
  try {
    await post(memberId, {
      kind: "freekick",
      speedKmh: r.speedKmh,
      speedLo: r.speedRange?.[0] ?? null,
      speedHi: r.speedRange?.[1] ?? null,
      distM: r.distanceM,
      elevDeg: r.elevDeg,
      grade: r.grade,
      clientKey: newKey(),
      measuredAt: Date.now(),
    });
  } catch {}
}

/**
 * 폰 최고 기록 ↔ 서버. 회원이 아니면 아무것도 안 한다.
 * 돌려주는 값: 서버의 { best, records } (불러오지 못하면 null)
 */
export async function syncMyRecords(): Promise<RecordSummary | null> {
  const memberId = memberMark();
  if (!memberId) return null;
  try {
    const local = readLocalBest(memberId);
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
      if (saved && localStorage.getItem(pending) === rawPending) {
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
    if (serverBest > (local?.kmh ?? 0)) writeLocalBest(memberId, { kmh: serverBest, at: Date.parse(data.best!.measuredAt) || Date.now() });
    return data;
  } catch {
    return null;
  }
}
