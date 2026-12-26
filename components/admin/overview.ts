"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Level } from "@/lib/virtual-lab";
import type { autoLine, codeHistory } from "@/lib/virtual-lab/auto";

/** 관리자 홈과 '도구와 설정' 이 같이 쓰는 현황(/api/admin/overview)과 토큰 */

const TOKEN_KEY = "freekickAdminReferenceToken";
export type Worker = { at?: string; host?: string; seconds?: number; cv?: string; cv_expected?: string | null };
export type Heartbeat = { at?: string; host?: string; usb?: boolean; paused?: boolean; folder?: string };
type CollectItem = { id: string; title?: string; decision?: string; reason?: string; device?: string; priority?: number; file?: string | null; error?: string | null };
export type Collector = {
  at?: string;
  host?: string;
  last?: { found?: number; new?: number; keep?: number; review?: number; reject?: number; downloaded?: number; moved?: number; waiting?: number; errors?: string[]; queries?: string[] };
  totals?: { seen?: number; keep?: number; review?: number; reject?: number; downloaded?: number };
  queue?: number;
  downloaded?: CollectItem[];
  review?: CollectItem[];
};
export type ErrSummary = { n: number; bias: number | null; medianAbs: number | null; maxAbs: number | null; items: { file: string; kick: number; status: string; measured: number; truth: number; err: number }[] };
export type Accuracy = { radar: { all: ErrSummary; sure: ErrSummary }; penalty: ErrSummary; otherTruth: number };
export type LabOverview = {
  on: boolean;
  auto: ReturnType<typeof autoLine>;
  code: string | null;
  history: ReturnType<typeof codeHistory>;
  good: number;
  total: number;
  todo: number;
  fixed: number;
  top: { key: string; title: string; evidence: string; med: number | null; level: Level }[];
  order: string | null;
};
export type Overview = {
  generatedAt: string;
  db: { bytes: number; images: { count: number; bytes: number } };
  records: { total: number; week: number; users: number; last: string | null };
  references: { total: number; active: number; last: string | null };
  refauto: { videos: number; kicks: Record<string, number>; editsPending: number; manualRefs: number; worker: Worker | null; heartbeat?: Heartbeat | null };
  collector?: Collector | null;
  accuracy?: Accuracy;
  lab?: LabOverview;
};

const BAD_TOKEN = "토큰이 맞지 않습니다.";
async function fetchOverview(token: string): Promise<{ data?: Overview; error?: string }> {
  try {
    const res = await fetch("/api/admin/overview", { headers: token ? { "x-admin-token": token } : {}, cache: "no-store" });
    if (res.status === 401) return { error: BAD_TOKEN };
    const j = await res.json();
    if (!res.ok) return { error: j?.error ?? "현황을 불러오지 못했습니다." };
    return { data: j };
  } catch {
    return { error: "현황을 불러오지 못했습니다." };
  }
}

const TOKEN_EVENT = "admin-token-change";
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(TOKEN_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(TOKEN_EVENT, cb);
  };
}
function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}
export function saveToken(t: string) {
  try {
    localStorage.setItem(TOKEN_KEY, t);
  } catch {}
  window.dispatchEvent(new Event(TOKEN_EVENT));
}

export function useOverview(configured: boolean) {
  // 토큰은 이 기기의 localStorage 에 있다 (서버 렌더 때는 null → 깜빡임 없이 클라이언트에서 채움)
  const stored = useSyncExternalStore(subscribe, readToken, () => null);
  const token = stored ?? "";
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const needToken = stored !== null && configured && (!token || error === BAD_TOKEN);

  // /admin#t=<토큰> 으로 열면 토큰을 이 기기에 저장하고 주소에서 지운다 (#뒤는 서버로 가지 않음).
  // 아이폰 홈 화면 앱은 사파리와 저장소가 달라, 이 링크 한 번이면 따로 입력하지 않아도 된다.
  useEffect(() => {
    const m = window.location.hash.match(/^#t=(.+)$/);
    if (!m) return;
    history.replaceState(null, "", window.location.pathname + window.location.search);
    saveToken(decodeURIComponent(m[1]).trim());
  }, []);

  const apply = (r: { data?: Overview; error?: string }) => {
    if (r.data) setData(r.data);
    setError(r.error ?? null);
  };
  const load = useCallback(async () => {
    setLoading(true);
    apply(await fetchOverview(token));
    setLoading(false);
  }, [token]);
  // 처음 열 때·토큰을 바꿨을 때 (결과는 비동기 콜백에서 반영)
  useEffect(() => {
    if (stored === null || (configured && !token)) return;
    let alive = true;
    void fetchOverview(token).then((r) => alive && apply(r));
    return () => {
      alive = false;
    };
  }, [stored, token, configured]);
  return { data, error, loading, needToken, token, ready: stored !== null, load };
}

export function ago(iso: string | null | undefined, now: string) {
  if (!iso) return "기록 없음";
  const s = (new Date(now).getTime() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "방금";
  if (s < 3600) return `${Math.round(s / 60)}분 전`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)}시간 전`;
  return `${Math.round(s / 86400)}일 전`;
}
