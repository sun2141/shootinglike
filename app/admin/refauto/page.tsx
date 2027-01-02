"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Clock, Cpu, ExternalLink, EyeOff, Gauge, Loader2, Pencil, RefreshCw, RotateCcw, Scissors, Search, Upload, X, ZoomIn, ZoomOut } from "lucide-react";
import KickMedia, { type Clip } from "@/components/admin/KickMedia";
import { useVideoWakeup } from "@/lib/ios-video";
import { EDGE_STEPS, GOAL_TOO_LITTLE, goalInput, goalSides, goalTapsOk, type GoalMode } from "@/lib/rearview/goal-taps";

/**
 * 프리킥 레퍼런스 자동 작업 결과 (scripts/refauto 가 Mac 에서 올린 것).
 * Mac 이 꺼져 있어도 결과를 보고 확정·제외·수정 요청을 남길 수 있다.
 * 수정 요청은 Mac 이 다음에 켜질 때 가져가 다시 계산한다.
 */

const ADMIN_TOKEN_STORAGE_KEY = "freekickAdminReferenceToken";
const PAGE = 12;

type Kick = {
  id: string;
  videoId: string;
  kick: number;
  status: string;
  source: string;
  reasons: string[] | null;
  notes: string[] | null;
  speedKmh: number | null;
  elevDeg: number | null;
  distM: number | null;
  rmsPx: number | null;
  trackPoints: number | null;
  data: Record<string, unknown> | null;
  overlayImageId: string | null;
  frameImageId: string | null;
  candidateFrames: { n: number; imageId: string }[] | null;
  referenceId: string | null;
};
type Video = {
  id: string;
  file: string;
  status: string;
  reason: string | null;
  meta: Record<string, unknown> | null;
  info: { width?: number; height?: number; rotate?: number; source?: Source; clip?: Clip | null } | null;
  kicks: Kick[];
};
/** 유튜브 수집(scripts/refauto/collect.py)으로 들어온 영상의 출처와 Jev 판단 */
type Source = { id: string; url: string; title?: string; channel?: string; device?: string; radar?: number; smart?: number; penalty?: number; reason?: string };
type Truth = { kmh: number; value: number; unit: "kmh" | "mph"; device: string; note?: string | null };
const DEVICE_KO: Record<string, string> = { radar: "레이더", tracking: "추적 장비", smart_ball: "스마트볼·앱", other: "기타·모름" };
const JEV_DEVICE_KO: Record<string, string> = { radar: "레이더", smart_ball_or_app: "스마트볼·앱", tracking_system: "추적 장비", none_or_unknown: "측정 없음·모름" };
const PENALTY_M = 11;
type Edit = { id: string; videoId: string; kick: number; action: string; status: string; result: string | null; createdAt: string; doneAt?: string | null };
type ManualRef = { file: string; kick: number; status: string; speed_kmh: number; speed_range?: number[]; dist_m?: number; result?: string; method?: string };
type Payload = {
  videos: Video[];
  edits: Edit[];
  state: { worker?: { at?: string; host?: string; folder?: string; summary?: string; cv?: string; cv_expected?: string | null }; manual_refs?: ManualRef[] };
};

const STATUS_KO: Record<string, string> = {
  A: "확정",
  B: "추정",
  review: "확인 필요",
  manual: "수동 확정",
  rejected: "제외",
  not_measurable: "측정 불가",
  auto_excluded: "자동 제외",
  not_freekick: "프리킥 아님",
  error: "오류",
};
const STATUS_COLOR: Record<string, string> = {
  A: "text-[var(--color-neon-green)] border-[var(--color-neon-green)]/40",
  manual: "text-[var(--color-neon-green)] border-[var(--color-neon-green)]/40",
  B: "text-yellow-200 border-yellow-200/40",
  review: "text-orange-300 border-orange-300/40",
  rejected: "text-gray-400 border-gray-500/40",
  not_measurable: "text-red-300 border-red-300/40",
  auto_excluded: "text-gray-400 border-gray-500/40",
  not_freekick: "text-gray-400 border-gray-500/40",
  error: "text-red-300 border-red-300/40",
};
const TABS = ["edited", "review", "done", "B", "A", "manual", "not_measurable", "excluded", "auto_excluded", "not_freekick", "rejected", "truth", "youtube", "manual_refs", "all"] as const;
/** 늘 보이는 큰 탭 — 나머지는 '세부 보기'를 열면 보인다 */
const MAIN_TABS = ["review", "done", "B", "not_measurable", "excluded", "all"] as const;
const TAB_KO: Record<string, string> = {
  all: "전체",
  manual_refs: "수동 분석",
  truth: "정답 있음",
  youtube: "유튜브 수집",
  edited: "최근 수정",
  done: "확정",
  A: "자동 확정",
  excluded: "제외",
  rejected: "직접 제외",
};
/** 묶음 탭: 확정 = 자동 확정 + 수동 확정, 제외 = 직접 제외 + 자동 제외 + 프리킥 아님 */
const GROUP: Record<string, readonly string[]> = { done: ["A", "manual"], excluded: ["rejected", "auto_excluded", "not_freekick"] };
const EXCLUDED = new Set(GROUP.excluded);
/** 제외 목록 순서: 0 있을 법한 속도(자동 제외 기준과 같은 40~160 km/h) · 1 그 밖의 속도 · 2 속도 없음 */
const speedRank = (k: Kick | null) => (k?.speedKmh == null ? 2 : k.speedKmh >= 40 && k.speedKmh <= 160 ? 0 : 1);
const hasTruth = (k: Kick | null) => !!k && (!!(k.data?.truth as Truth | undefined) || k.data?.penalty === true);
type Tab = (typeof TABS)[number];

type Item = { video: Video; kick: Kick | null; status: string };

/**
 * 키커 발·머리 점이 계산에 쓰이는지 (scripts/refauto 의 규칙과 같다).
 *  - never: 킥별로 나눈 영상 (pipeline.split_clip) — 앱 측정으로만 재고 사람 키를 쓰지 않는다
 *  - goal: 골대를 못 찾아 앱 측정·공 크기로 잰 킥 — 골대까지 찍어야 기존 방식으로 다시 재며 키커를 쓴다
 *  - yes: 골대를 찾아 기존 방식(pipeline.py)으로 잰 킥
 */
type KickerUse = "yes" | "goal" | "never";
const byApp = (k: Kick) => k.source === "app" || (k.reasons ?? []).some((r) => r.startsWith("앱 측정"));
function kickerUse(it: Item): KickerUse {
  const k = it.kick;
  if (!k || it.video.meta?.kick) return "never";
  return byApp(k) || k.data?.no_goal === true || k.status === "not_measurable" ? "goal" : "yes";
}
/** 추정(B) 킥에서 할 일. 키커를 찍으면 확정될 수 있는 킥만 그렇게 안내한다 */
const wantsKicker = (it: Item) => it.status === "B" && kickerUse(it) === "yes" && !it.video.meta?.kicker_cm;

const noop = () => () => {};

function ago(iso?: string) {
  if (!iso) return "없음";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "방금";
  if (s < 3600) return `${Math.round(s / 60)}분 전`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)}시간 전`;
  return `${Math.round(s / 86400)}일 전`;
}

export default function RefautoAdminPage() {
  const [token, setToken] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return localStorage.getItem(ADMIN_TOKEN_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [data, setData] = useState<Payload | null>(null);
  const [tabSel, setTab] = useState<Tab | null>(null);
  const [moreTabs, setMoreTabs] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** 확정·제외를 누르면 카드가 탭에서 사라지므로, 아래 알림에서 바로 되돌릴 수 있게 */
  const [undo, setUndo] = useState<{ videoId: string; kick: number } | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [images, setImages] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());

  const headers = useCallback(() => {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (token.trim()) h["x-admin-token"] = token.trim();
    return h;
  }, [token]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/refauto", { headers: headers(), cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "불러오지 못했습니다.");
      setData(j);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [headers]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const imageUrl = useCallback((id: string | null | undefined) => (id ? (images[id] ?? null) : null), [images]);

  const items: Item[] = useMemo(() => {
    const out: Item[] = [];
    for (const v of data?.videos ?? []) {
      if (!v.kicks.length) out.push({ video: v, kick: null, status: v.status });
      for (const k of v.kicks) out.push({ video: v, kick: k, status: k.status });
    }
    return out;
  }, [data]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length, manual_refs: data?.state.manual_refs?.length ?? 0 };
    for (const i of items) {
      c[i.status] = (c[i.status] ?? 0) + 1;
      for (const [g, members] of Object.entries(GROUP)) if (members.includes(i.status)) c[g] = (c[g] ?? 0) + 1;
      if (hasTruth(i.kick)) c.truth = (c.truth ?? 0) + 1;
      if (i.video.info?.source) c.youtube = (c.youtube ?? 0) + 1;
    }
    return c;
  }, [items, data]);

  // 탭을 고르기 전에는: 사람이 볼 것이 있는 탭부터 — 확인 필요 → 추정 → 확정 → 측정 불가 → 전체
  // 대시보드에서 ?tab=… 으로 들어오면 그 탭부터
  const urlTab = useSyncExternalStore(noop, () => new URLSearchParams(window.location.search).get("tab"), () => null);
  const tab: Tab =
    tabSel ??
    ((TABS as readonly string[]).includes(urlTab ?? "") ? (urlTab as Tab) : null) ??
    (counts.review || !data ? "review" : counts.B ? "B" : counts.done ? "done" : counts.not_measurable ? "not_measurable" : "all");

  const pending = useMemo(() => {
    const m = new Map<string, Edit>();
    for (const e of data?.edits ?? []) if (e.status === "pending" || e.status === "working") m.set(`${e.videoId}#${e.kick}`, e);
    return m;
  }, [data]);
  /** 킥마다 가장 최근 수정 요청 (정답 저장·대체된 요청 제외) — 카드에 '대기 → 계산 중 → 반영됨' 으로 보인다 */
  const lastEdit = useMemo(() => {
    const m = new Map<string, Edit>();
    for (const e of data?.edits ?? []) {
      if (e.action === "truth" || e.status === "superseded") continue;
      const key = `${e.videoId}#${e.kick}`;
      const old = m.get(key);
      if (!old || old.createdAt < e.createdAt) m.set(key, e);
    }
    return m;
  }, [data]);

  // 대기·계산 중인 요청이 있으면 1분마다 다시 불러와 진행이 보이게
  useEffect(() => {
    if (!pending.size) return;
    const t = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(t);
  }, [pending.size, load]);

  const post = useCallback(
    async (url: string, body: unknown, ok: string) => {
      setLoading(true);
      setMessage(null);
      setUndo(null);
      try {
        const res = await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify(body) });
        const j = await res.json();
        if (!res.ok) throw new Error(j?.error ?? "저장하지 못했습니다.");
        setMessage(ok);
        await load();
        return true;
      } catch (e) {
        setMessage(e instanceof Error ? e.message : "저장하지 못했습니다.");
        setLoading(false);
        return false;
      }
    },
    [headers, load]
  );

  /** 확정·제외. 누르면 바로 반영되고, 아래 알림의 '되돌리기'로 취소할 수 있다 */
  const decide = async (it: Item, action: "accept" | "reject") => {
    const at = { videoId: it.video.id, kick: it.kick!.kick };
    // 누르는 순간의 탭에 머문다 (마지막 카드를 처리했을 때 다른 탭으로 튀지 않게)
    setTab(tab);
    const name = `${it.video.file} 킥${at.kick}`;
    if (await post("/api/admin/refauto/edits", { ...at, action }, action === "accept" ? `${name}: 확정했습니다.` : `${name}: 제외했습니다.`)) setUndo(at);
  };

  // 알림은 잠시 뒤 사라진다 (되돌리기가 있으면 조금 더 오래)
  useEffect(() => {
    if (!message || !data) return; // 목록을 못 불러온 이유는 그대로 둔다
    const t = window.setTimeout(() => {
      setMessage(null);
      setUndo(null);
    }, undo ? 10_000 : 6_000);
    return () => window.clearTimeout(t);
  }, [message, undo, data]);

  /** 수동 분석(사람이 3D 로 보정한 값) — 파일 이름으로 카드에 함께 보여 준다 */
  const manualByFile = useMemo(() => {
    const m = new Map<string, ManualRef>();
    for (const r of data?.state.manual_refs ?? []) m.set(`${r.file.normalize("NFC")}#${r.kick}`, r);
    return m;
  }, [data]);

  const filtered = useMemo(() => {
    const q = query.trim().normalize("NFC").toLowerCase();
    // 파일 이름을 찾으면 탭과 상관없이 전체에서 찾는다 (예: '06' → 06.MP4 가 어느 탭에 있든 보인다)
    if (q) return items.filter((i) => i.video.file.normalize("NFC").toLowerCase().includes(q));
    if (tab === "all") return items;
    if (tab === "truth") return items.filter((i) => hasTruth(i.kick));
    if (tab === "youtube") return items.filter((i) => i.video.info?.source);
    if (tab === "edited") return items.filter((i) => i.kick && lastEdit.has(`${i.video.id}#${i.kick.kick}`));
    const list = items.filter((i) => (GROUP[tab] ? GROUP[tab].includes(i.status) : i.status === tab));
    // 제외 목록은 속도가 나온 킥부터, 그중 있을 법한 속도를 더 위로 (파일 순서는 그대로)
    return EXCLUDED.has(tab) || tab === "excluded" ? [...list].sort((a, b) => speedRank(a.kick) - speedRank(b.kick)) : list;
  }, [items, tab, lastEdit, query]);
  // 휴대폰 데이터·DB 읽기를 아끼려고 카드(이미지)는 12개씩만 띄운다
  const [limit, setLimit] = useState(PAGE);
  const shown = useMemo(() => filtered.slice(0, limit), [filtered, limit]);
  const worker = data?.state.worker;

  // 이미지는 토큰 헤더가 필요해서 fetch → blob URL 로 띄운다 (보이는 것만)
  const neededImages = useMemo(() => {
    const ids = shown.map((i) => i.kick?.overlayImageId ?? i.kick?.frameImageId).filter(Boolean) as string[];
    const k = editing?.kick;
    if (k) {
      const clipId = (k.data?.clip as { imageId?: string } | null | undefined)?.imageId;
      ids.push(...([k.frameImageId, ...(k.candidateFrames ?? []).map((c) => c.imageId), clipId].filter(Boolean) as string[]));
    }
    return ids;
  }, [shown, editing]);

  /** 이미지·짧은 영상 하나 받기. 이미 받았거나 받는 중이면 그대로 둔다. 실패하면 false */
  const fetchImage = useCallback(
    async (id: string) => {
      if (requested.current.has(id)) return true;
      requested.current.add(id);
      try {
        const r = await fetch(`/api/admin/refauto/image/${id}`, { headers: headers() });
        if (!r.ok) throw new Error(String(r.status));
        const url = URL.createObjectURL(await r.blob());
        setImages((m) => ({ ...m, [id]: url }));
        return true;
      } catch {
        requested.current.delete(id);
        return false;
      }
    },
    [headers]
  );

  useEffect(() => {
    queueMicrotask(() => {
      for (const id of neededImages) void fetchImage(id);
    });
  }, [neededImages, fetchImage]);

  return (
    <div className="safe-top min-h-screen p-4 sm:p-8">
      <header className="max-w-6xl mx-auto flex items-center justify-between mb-6">
        <Link href="/admin" className="text-gray-400 hover:text-white flex items-center gap-2">
          <ArrowLeft size={20} />
          <span>관리자</span>
        </Link>
        <span className="font-mono text-sm tracking-widest text-[var(--color-neon-green)]">REFAUTO</span>
      </header>

      <main className="max-w-6xl mx-auto flex flex-col gap-5">
        <div>
          <h1 className="text-2xl font-bold mb-1">프리킥 레퍼런스 자동 작업</h1>
          <p className="text-gray-400 text-sm">
            영상을 보고 맞으면 확정, 이상하면 제외를 누르세요. 수정한 것은 Mac 이 다시 계산합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {(!data || showToken) && (
            <input
              type="password"
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                try {
                  localStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, e.target.value);
                } catch {}
              }}
              placeholder="관리자 토큰"
              className="rounded-lg bg-white/5 border border-white/10 px-3 py-2 text-base sm:text-sm flex-1 min-w-0 sm:flex-none sm:w-56"
            />
          )}
          <button
            onClick={() => {
              setMessage(null);
              setUndo(null);
              void load();
            }}
            className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm hover:bg-white/5">
            {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} 새로고침
          </button>
          {data && (
            <button onClick={() => setShowToken((v) => !v)} className="ml-auto px-1 py-2 text-xs text-gray-500 underline underline-offset-2">
              {showToken ? "토큰 닫기" : "토큰 바꾸기"}
            </button>
          )}
          <span className="flex items-center gap-2 text-sm text-gray-400">
            <Cpu size={16} />
            Mac 마지막 동기화 {ago(worker?.at)}
            {worker?.host ? ` · ${worker.host}` : ""}
            {pending.size ? ` · 반영 대기 ${pending.size}건` : ""}
          </span>
        </div>
        {worker?.cv && worker.cv_expected && worker.cv !== worker.cv_expected && (
          <div className="rounded-lg border border-yellow-300/30 bg-yellow-300/10 px-3 py-2 text-sm text-yellow-100">
            Mac 의 OpenCV 판({worker.cv})이 검증한 판({worker.cv_expected})과 달라 검출 결과가 다를 수 있습니다. Mac 에서{" "}
            <code className="font-mono">bash scripts/refauto/install_launchd.sh /Volumes/KICKDOSA/freekick</code> 를 한 번 실행하세요.
          </div>
        )}

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE);
              }}
              placeholder="파일 이름 찾기 (예: 06, IMG_0024)"
              className="w-full rounded-lg bg-white/5 border border-white/10 pl-9 pr-3 py-2 text-base sm:text-sm"
            />
          </div>
          <button
            onClick={() => setMoreTabs((v) => !v)}
            className={`shrink-0 rounded-lg border px-3 py-2 text-sm ${moreTabs ? "border-[var(--color-neon-green)]/50 text-[var(--color-neon-green)]" : "border-white/15 text-gray-300"}`}
          >
            세부 보기
          </button>
        </div>

        <div className="-mx-4 px-4 flex gap-2 overflow-x-auto whitespace-nowrap pb-1 sm:mx-0 sm:px-0 sm:flex-wrap sm:overflow-visible">
          {(moreTabs ? TABS : MAIN_TABS)
            .filter((t) => (t === "edited" ? lastEdit.size : counts[t]) || t === "review" || t === "all" || (!moreTabs && t !== "B"))
            .map((t) => (
            <button
              key={t}
              onClick={() => {
                setTab(t);
                setQuery("");
                setLimit(PAGE);
              }}
              className={`shrink-0 rounded-full px-3 py-2 sm:py-1.5 text-sm border ${
                tab === t && !query ? "bg-[var(--color-neon-green)] text-black border-transparent" : "border-white/15 text-gray-300 hover:bg-white/5"
              }`}
            >
              {TAB_KO[t] ?? STATUS_KO[t]} {t === "edited" ? lastEdit.size : (counts[t] ?? 0)}
            </button>
          ))}
        </div>

        {tab === "B" && !query && (
          <p className="-mt-1 rounded-lg border border-yellow-200/20 bg-yellow-200/5 px-3 py-2 text-sm text-gray-200">
            속도는 나왔지만 자동으로는 확정하지 못한 킥입니다. 영상을 보고 확정이나 제외를 고르세요. 잘 모르겠으면 그대로 두어도 됩니다.
          </p>
        )}
        {query && <p className="text-xs text-gray-400 -mt-2">&quot;{query}&quot; 찾은 결과 {filtered.length}개 (모든 탭에서)</p>}
        {tab === "manual_refs" && !query ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-gray-400 text-left">
                <tr>
                  <th className="py-2 pr-4">영상</th>
                  <th className="py-2 pr-4">판정</th>
                  <th className="py-2 pr-4 text-right">초속</th>
                  <th className="py-2 pr-4 text-right">거리</th>
                  <th className="py-2">결과·방법</th>
                </tr>
              </thead>
              <tbody>
                {(data?.state.manual_refs ?? []).map((m) => (
                  <tr key={`${m.file}#${m.kick}`} className="border-t border-white/10">
                    <td className="py-2 pr-4">{m.file}</td>
                    <td className="py-2 pr-4">{m.status === "manual" ? "확정" : "추정"}</td>
                    <td className="py-2 pr-4 text-right font-mono">
                      {m.speed_kmh.toFixed(1)}
                      {m.speed_range ? ` (${m.speed_range[0]}~${m.speed_range[1]})` : ""}
                    </td>
                    <td className="py-2 pr-4 text-right font-mono">{m.dist_m ?? ""}</td>
                    <td className="py-2 text-gray-400">
                      {m.result} · {m.method}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((it) => {
              const k = it.kick;
              const img = imageUrl(k?.overlayImageId ?? k?.frameImageId);
              const clip = (k ? (k.data?.clip as Clip | null | undefined) : it.video.info?.clip) ?? null;
              const reasons = [...new Set(k ? (k.reasons ?? []) : [it.video.reason ?? ""])];
              return (
                <div key={`${it.video.id}#${k?.kick ?? 0}`} className="glass-card overflow-hidden flex flex-col">
                  {(k || clip) && (
                    <KickMedia
                      alt={k ? `${it.video.file} 킥${k.kick}` : it.video.file}
                      image={img}
                      hasImage={!!(k?.overlayImageId ?? k?.frameImageId)}
                      clip={clip}
                      clipUrl={imageUrl(clip?.imageId)}
                      tKick={typeof k?.data?.t_kick === "number" ? k.data.t_kick : null}
                      onNeedClip={fetchImage}
                    />
                  )}
                  {!k && clip?.part && <p className="px-4 pt-2 text-xs text-gray-400">긴 영상이라 앞 20초만 보입니다.</p>}
                  <div className="p-4 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold break-all">
                        {it.video.file}
                        {k ? ` · 킥${k.kick}` : ""}
                      </span>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-bold ${STATUS_COLOR[it.status] ?? ""}`}>
                        {STATUS_KO[it.status] ?? it.status}
                      </span>
                    </div>
                    {k?.speedKmh != null && (
                      <div className="flex items-baseline justify-between gap-2 flex-wrap">
                        <span className="font-mono text-2xl font-bold">{k.speedKmh.toFixed(1)} km/h</span>
                        <span className="text-xs text-gray-400">
                          {[
                            k.elevDeg != null && `발사각 ${k.elevDeg.toFixed(0)}°`,
                            k.distM != null && `거리 ${k.distM.toFixed(1)} m`,
                            k.rmsPx != null && `궤적 오차 ${k.rmsPx.toFixed(1)}px`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                    )}
                    {k && manualByFile.get(`${it.video.file.normalize("NFC")}#${k.kick}`) && (
                      <ManualLine m={manualByFile.get(`${it.video.file.normalize("NFC")}#${k.kick}`)!} />
                    )}
                    {(k?.notes ?? []).length > 0 && <div className="text-xs text-gray-400">{k!.notes!.join(" · ")}</div>}
                    {reasons.filter(Boolean).length > 0 && (
                      <ul className="list-disc pl-4 text-xs text-gray-400 space-y-0.5">
                        {reasons.filter(Boolean).map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    )}
                    {it.video.info?.source && <SourceLine src={it.video.info.source} />}
                    {k && <EditStatus edit={lastEdit.get(`${it.video.id}#${k.kick}`)} macAt={worker?.at} />}
                    {k?.referenceId && <div className="text-xs text-[var(--color-neon-green)]">레퍼런스 정답표에 등록됨</div>}
                    {it.status === "B" && (
                      <p className="rounded-lg bg-yellow-200/10 px-2.5 py-2 text-xs text-yellow-100">
                        {wantsKicker(it)
                          ? "키커의 발과 머리를 찍고 키를 넣으면 자동으로 확정될 수 있어요. 영상을 보고 바로 확정해도 됩니다."
                          : clip
                            ? "'영상 보기'로 킥과 속도가 맞는지 보고 확정하세요. 발·머리는 찍지 않아도 됩니다."
                            : "킥과 속도가 맞는지 보고 확정하세요. 발·머리는 찍지 않아도 됩니다."}
                      </p>
                    )}
                    {k && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {k.speedKmh != null && k.status !== "manual" && (
                          <button
                            onClick={() => void decide(it, "accept")}
                            disabled={loading}
                            className={`flex h-11 items-center gap-1 rounded-lg px-3 text-sm font-semibold disabled:opacity-50 ${k.status === "A" ? "border border-white/15" : "bg-[var(--color-neon-green)] text-black"}`}
                          >
                            <Check size={14} /> 이 값으로 확정
                          </button>
                        )}
                        <button onClick={() => setEditing(it)} className="flex h-11 items-center gap-1 rounded-lg border border-white/15 px-3 text-sm">
                          <Pencil size={14} /> {wantsKicker(it) ? "키커 찍기" : "수정"}
                        </button>
                        {k.status === "auto_excluded" && (
                          <button
                            onClick={() =>
                              void post(
                                "/api/admin/refauto/edits",
                                { videoId: it.video.id, kick: k.kick, action: "keep" },
                                "되돌리기를 요청했습니다. Mac 이 다시 계산하고 다시는 자동 제외하지 않습니다."
                              )
                            }
                            className="flex h-11 items-center gap-1 rounded-lg border border-white/15 px-3 text-sm"
                          >
                            <RotateCcw size={14} /> 되돌리기
                          </button>
                        )}
                        {(k.status === "rejected" || k.status === "manual") && k.source === "manual" && (
                          <button
                            onClick={() =>
                              void post(
                                "/api/admin/refauto/edits",
                                { videoId: it.video.id, kick: k.kick, action: "restore" },
                                k.status === "rejected"
                                  ? "제외를 취소했습니다. Mac 이 다시 계산해 자동 판정으로 돌려놓습니다."
                                  : "확정을 취소했습니다. Mac 이 다시 계산해 자동 판정으로 돌려놓습니다."
                              )
                            }
                            className="flex h-11 items-center gap-1 rounded-lg border border-white/15 px-3 text-sm"
                          >
                            <RotateCcw size={14} /> {k.status === "rejected" ? "제외 취소" : "확정 취소"}
                          </button>
                        )}
                        {!EXCLUDED.has(k.status) && (
                          <button
                            onClick={() => void decide(it, "reject")}
                            disabled={loading}
                            className="flex h-11 items-center gap-1 rounded-lg border border-white/15 px-3 text-sm"
                          >
                            <X size={14} /> 제외
                          </button>
                        )}
                        {["A", "manual"].includes(k.status) && !k.referenceId && (
                          <button
                            onClick={() => void post("/api/admin/refauto/register", { kickId: k.id }, "레퍼런스 정답표에 등록했습니다.")}
                            className="flex h-11 items-center gap-1 rounded-lg border border-[var(--color-neon-green)]/40 text-[var(--color-neon-green)] px-3 text-sm"
                          >
                            <Upload size={14} /> 정답표 등록
                          </button>
                        )}
                      </div>
                    )}
                    {k && (
                      <TruthBox
                        kick={k}
                        busy={loading}
                        onSave={(truth, penalty) =>
                          post("/api/admin/refauto/edits", { videoId: it.video.id, kick: k.kick, action: "truth", truth, penalty }, "정답을 저장했습니다.")
                        }
                      />
                    )}
                  </div>
                </div>
              );
            })}
            {!shown.length && <p className="text-gray-400 text-sm">해당하는 항목이 없습니다.</p>}
            {filtered.length > shown.length && (
              <button
                onClick={() => setLimit((n) => n + PAGE)}
                className="sm:col-span-2 lg:col-span-3 rounded-xl border border-white/15 py-3 text-sm text-gray-300"
              >
                더 보기 ({shown.length}/{filtered.length})
              </button>
            )}
          </div>
        )}
      </main>

      {message && (
        <div className="fixed inset-x-0 bottom-0 z-[60] flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))]" role="status">
          <div className="flex w-full max-w-md items-center gap-3 rounded-xl border border-white/15 bg-[#1b222c] px-4 py-3 text-sm shadow-lg shadow-black/60">
            <span className="min-w-0 flex-1 break-words">{message}</span>
            {undo && (
              <button
                onClick={() => void post("/api/admin/refauto/edits", { ...undo, action: "restore" }, "되돌리기를 요청했습니다. Mac 이 다시 계산하면 원래 판정으로 돌아갑니다 (최대 30분).")}
                className="h-11 shrink-0 rounded-lg border border-white/20 px-3 font-semibold text-[var(--color-neon-green)]"
              >
                되돌리기
              </button>
            )}
            <button
              onClick={() => {
                setMessage(null);
                setUndo(null);
              }}
              aria-label="알림 닫기"
              className="flex h-11 w-9 shrink-0 items-center justify-center text-gray-400"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {editing?.kick && (
        <Editor
          item={editing}
          imageUrl={imageUrl}
          onClose={() => setEditing(null)}
          onSave={async (meta, clicks) => {
            const ok = await post(
              "/api/admin/refauto/edits",
              { videoId: editing.video.id, kick: editing.kick!.kick, action: "recompute", meta, clicks },
              "수정 요청을 남겼습니다. 카드에 '대기 중 → Mac 계산 중 → 반영됨' 으로 진행이 보이고, '최근 수정' 탭에서 모아 볼 수 있어요."
            );
            if (ok) setEditing(null);
          }}
        />
      )}
    </div>
  );
}

const ACTION_KO: Record<string, string> = {
  recompute: "다시 계산",
  accept: "확정 기록",
  reject: "제외 기록",
  keep: "자동 제외 되돌리기",
  restore: "제외·확정 취소",
};

/** 사람이 골대·선·사람 키로 3D 보정한 값 (수동 분석) */
function ManualLine({ m }: { m: ManualRef }) {
  return (
    <div className="rounded-lg border border-[var(--color-neon-green)]/30 bg-[var(--color-neon-green)]/5 px-2.5 py-1.5 text-xs text-gray-200">
      <span className="text-[var(--color-neon-green)] font-semibold">사람 3D 보정 {m.status === "manual" ? "확정" : "추정"}</span>{" "}
      <span className="font-mono">
        {m.speed_kmh.toFixed(1)} km/h{m.speed_range ? ` (${m.speed_range[0]}~${m.speed_range[1]})` : ""}
      </span>
      {m.result ? ` · ${m.result}` : ""}
    </div>
  );
}

/** 수정 요청 진행: 대기 중 → Mac 계산 중 → 반영됨(전후 결과) / 실패. 최근 24시간 것만 */
function EditStatus({ edit, macAt }: { edit?: Edit; macAt?: string }) {
  if (!edit) return null;
  const what = ACTION_KO[edit.action] ?? edit.action;
  if (edit.status === "pending") {
    return (
      <div className="flex items-start gap-1.5 rounded-lg border border-yellow-200/30 bg-yellow-200/10 px-2.5 py-1.5 text-xs text-yellow-100">
        <Clock size={13} className="mt-0.5 shrink-0" />
        <span>
          {what} 대기 중 · 요청 {ago(edit.createdAt)} — Mac 이 켜져 있으면 최대 30분 안에 시작 (Mac 마지막 동기화 {ago(macAt)})
        </span>
      </div>
    );
  }
  if (edit.status === "working") {
    return (
      <div className="flex items-start gap-1.5 rounded-lg border border-sky-300/30 bg-sky-300/10 px-2.5 py-1.5 text-xs text-sky-100">
        <Loader2 size={13} className="mt-0.5 shrink-0 animate-spin" />
        <span>Mac 이 {what} 중… 끝나면 여기에 결과가 나옵니다.</span>
      </div>
    );
  }
  if (edit.status === "failed") {
    return (
      <div className="flex items-start gap-1.5 rounded-lg border border-red-300/30 bg-red-300/10 px-2.5 py-1.5 text-xs text-red-200">
        <X size={13} className="mt-0.5 shrink-0" />
        <span>{what} 실패{edit.result ? `: ${edit.result}` : ""}</span>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-1.5 rounded-lg border border-[var(--color-neon-green)]/30 bg-[var(--color-neon-green)]/10 px-2.5 py-1.5 text-xs text-gray-100">
      <Check size={13} className="mt-0.5 shrink-0 text-[var(--color-neon-green)]" />
      <span>
        {what} 반영됨 · {ago(edit.doneAt ?? edit.createdAt)}
        {edit.result ? ` — ${edit.result}` : " (위 판정·숫자가 다시 계산한 결과)"}
      </span>
    </div>
  );
}

function pct(x: number) {
  return `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`;
}

function SourceLine({ src }: { src: Source }) {
  return (
    <a href={src.url} target="_blank" rel="noreferrer" className="flex items-start gap-1.5 text-xs text-sky-300 hover:underline">
      <ExternalLink size={13} className="mt-0.5 shrink-0" />
      <span className="break-all">
        유튜브 · {src.title ?? src.id}
        {src.device ? <span className="text-gray-400"> — Jev 추정: {JEV_DEVICE_KO[src.device] ?? src.device}</span> : null}
      </span>
    </a>
  );
}

/**
 * 정답 입력: 영상 속 레이더 숫자, 그리고 페널티킥(킥 지점~골라인 11 m)인지.
 * 레이더(·추적 장비) 숫자만 오차 통계에 쓴다. 스마트볼·앱 숫자는 20% 넘게 틀릴 수 있어 기록만 한다.
 */
function TruthBox({ kick, busy, onSave }: { kick: Kick; busy: boolean; onSave: (truth: Partial<Truth> | null, penalty: boolean | null) => Promise<boolean> }) {
  const d = kick.data ?? {};
  const truth = (d.truth as Truth | null | undefined) ?? null;
  const penalty = d.penalty === true ? true : d.penalty === false ? false : null;
  const p0 = Array.isArray(d.p0) ? (d.p0 as number[]) : null;
  const looksPenalty = penalty === null && kick.distM != null && kick.distM > 9.8 && kick.distM < 12.2 && (!p0 || Math.abs(p0[0]) < 1.5);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(truth ? String(truth.value) : "");
  const [unit, setUnit] = useState<"kmh" | "mph">(truth?.unit ?? "kmh");
  const [device, setDevice] = useState(truth?.device ?? "radar");
  const [pen, setPen] = useState(penalty === true);
  const err = truth && kick.speedKmh ? kick.speedKmh / truth.kmh - 1 : null;
  const penErr = penalty && kick.distM ? kick.distM / PENALTY_M - 1 : null;

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs flex flex-col gap-1.5">
      {truth && (
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-gray-400">정답</span>
          <span className="font-mono font-semibold">{truth.kmh.toFixed(1)} km/h</span>
          {truth.unit === "mph" && <span className="text-gray-500">({truth.value} mph)</span>}
          <span className="text-gray-400">· {DEVICE_KO[truth.device] ?? truth.device}</span>
          {err !== null && (
            <span className={`font-mono font-semibold ${Math.abs(err) <= 0.07 ? "text-[var(--color-neon-green)]" : "text-orange-300"}`}>
              측정 {pct(err)}
            </span>
          )}
          {truth.device === "smart_ball" && <span className="text-gray-500">(통계 제외)</span>}
        </div>
      )}
      {penalty && (
        <div>
          <span className="text-gray-400">페널티킥</span>
          {penErr !== null && (
            <span className={`ml-2 font-mono ${Math.abs(penErr) <= 0.05 ? "text-[var(--color-neon-green)]" : "text-orange-300"}`}>
              계산 거리 {kick.distM!.toFixed(1)} m ({pct(penErr)})
            </span>
          )}
        </div>
      )}
      {looksPenalty && <div className="text-gray-400">킥 거리 {kick.distM!.toFixed(1)} m — 페널티킥이면 정답 입력에서 표시하세요</div>}
      {!open ? (
        <button onClick={() => setOpen(true)} className="flex items-center gap-1 self-start text-sky-300">
          <Gauge size={13} /> {truth || penalty ? "정답 고치기" : "정답 입력 (레이더 숫자 · 페널티킥)"}
        </button>
      ) : (
        <div className="flex flex-col gap-2 pt-1">
          <div className="flex gap-2">
            <input
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/[^0-9.]/g, ""))}
              placeholder="영상 속 속도"
              className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-base sm:text-sm font-mono"
            />
            <select value={unit} onChange={(e) => setUnit(e.target.value as "kmh" | "mph")} className="rounded-lg border border-white/15 bg-black/30 px-2 text-base sm:text-sm">
              <option value="kmh">km/h</option>
              <option value="mph">mph</option>
            </select>
          </div>
          <select value={device} onChange={(e) => setDevice(e.target.value)} className="rounded-lg border border-white/15 bg-black/30 px-2 py-2 text-base sm:text-sm">
            <option value="radar">레이더 건·레이더 부스</option>
            <option value="tracking">추적 장비 (TrackMan 등)</option>
            <option value="smart_ball">스마트볼·앱 (통계 제외)</option>
            <option value="other">기타·모름 (통계 제외)</option>
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={pen} onChange={(e) => setPen(e.target.checked)} className="h-4 w-4" />
            페널티킥 (페널티 지점에서 참)
          </label>
          <div className="flex gap-2">
            <button
              disabled={busy}
              onClick={async () => {
                const v = Number(value);
                const t = value && Number.isFinite(v) && v > 0 ? { value: v, unit, device } : null;
                if (await onSave(t, pen ? true : penalty === true ? false : null)) setOpen(false);
              }}
              className="flex-1 rounded-lg bg-sky-400 px-3 py-2 text-sm font-semibold text-black disabled:opacity-50"
            >
              저장
            </button>
            <button onClick={() => setOpen(false)} className="rounded-lg border border-white/15 px-3 py-2 text-sm">
              닫기
            </button>
          </div>
          <p className="text-gray-500">숫자를 비우고 저장하면 정답이 지워집니다. 레이더 숫자만 오차 통계에 들어갑니다.</p>
        </div>
      )}
    </div>
  );
}

type Tool = "kicker" | "goal" | "ball";
const NEED: Record<Tool, number> = { kicker: 2, goal: 4, ball: 2 };
const HINT: Record<Tool, string[]> = {
  kicker: ["키커 발바닥(땅)", "키커 머리 꼭대기"],
  goal: ["왼쪽 기둥 아래", "오른쪽 기둥 아래", "오른쪽 위 모서리", "왼쪽 위 모서리"],
  ball: ["멈춘 공의 중심", "공의 가장자리"],
};
const COLOR: Record<Tool, string> = { kicker: "#ffd400", goal: "#ff3df0", ball: "#35e0ff" };
/** 골대 모서리 대신 찍은 '보이는 끝' */
const EDGE_COLOR = "#ff9f1c";
const TOOL_KO: Record<Tool, string> = { kicker: "키커", goal: "골대", ball: "멈춘 공" };
/** 점 옮기기 감도: 손가락이 1 움직이면 점은 이만큼 (실제 앱과 같은 값) */
const FINE = 0.35;
/** 이미 찍은 점을 잡는 거리 (화면 px) */
const GRAB_PX = 34;
const ZOOMS = [1, 2, 3, 4];
type View = { z: number; tx: number; ty: number };

function Editor({
  item,
  imageUrl,
  onClose,
  onSave,
}: {
  item: Item;
  imageUrl: (id: string | null | undefined) => string | null;
  onClose: () => void;
  onSave: (meta: Record<string, unknown>, clicks: Record<string, unknown>) => Promise<void>;
}) {
  const k = item.kick!;
  const meta0 = item.video.meta ?? {};
  // 기준 장면 좌표 폭: 워커가 올린 coord_w, 없으면 Reader 규칙(가로 1920 이하로 축소)으로 영상 크기에서 계산
  const info = item.video.info ?? {};
  const rawW = [90, 270].includes(Number(info.rotate)) ? info.height : info.width;
  const coordW = Number((k.data ?? {}).coord_w) || (rawW ? Math.min(rawW, 1920) : 1920);
  const frames = [{ n: -1, imageId: k.frameImageId ?? "" }, ...(k.candidateFrames ?? [])].filter((f) => f.imageId);
  const [frame, setFrame] = useState(frames[0]?.imageId ?? "");
  /** 키커 점이 쓰이는 킥에서만 키커를 찍게 한다. 골대가 있어야 쓰이는 킥은 골대를 찍은 뒤에 열린다 */
  const use = kickerUse(item);
  const [tool, setTool] = useState<Tool>(wantsKicker(item) ? "kicker" : "goal");
  // 키커·공 점. 골대는 차례마다 '모서리 / 보이는 끝 / 안 보임' 이 있어 따로 둔다
  const [pts, setPts] = useState<Partial<Record<Exclude<Tool, "goal">, [number, number][]>>>({});
  const [goalPts, setGoalPts] = useState<([number, number] | null)[]>([]);
  const [goalModes, setGoalModes] = useState<GoalMode[]>([]);
  const [goalStep, setGoalStep] = useState<"corner" | "edge">("corner");
  /** 도구별로 지금 그려진 점 (골대의 안 보임 차례는 null) */
  const ptsOf = (t: Tool): ([number, number] | null)[] => (t === "goal" ? goalPts : (pts[t] ?? []));
  const setPtsOf = (t: Tool, f: (old: ([number, number] | null)[]) => ([number, number] | null)[]) => {
    if (t === "goal") setGoalPts((old) => f(old));
    else setPts((old) => ({ ...old, [t]: f(old[t] ?? []) as [number, number][] }));
  };
  /** 옮기는 중인 점: 누른 곳(sx,sy)과 그때 점 위치(px,py) — 손가락보다 느리게(FINE) 따라온다 */
  const [drag, setDrag] = useState<{ tool: Tool; idx: number; sx: number; sy: number; px: number; py: number } | null>(null);
  /** 확대경: 보여 줄 점(기준 장면 좌표)과 왼쪽에 둘지 */
  const [loupeAt, setLoupeAt] = useState<{ p: [number, number]; left: boolean } | null>(null);
  const loupeTimer = useRef<number | null>(null);
  /** 골대 네 차례를 다 찍었다 → 손을 떼면 멈춘 공 차례로 */
  const advanceToBall = useRef(false);
  /** 사진 확대·이동 (상자 안 px) — 실제 앱(프리킥 측정)과 같은 조작 */
  const [view, setView] = useState<View>({ z: 1, tx: 0, ty: 0 });
  const boxRef = useRef<HTMLDivElement>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<
    | { kind: "pinch"; d0: number; z0: number; cx: number; cy: number; tx0: number; ty0: number }
    | { kind: "press"; sx: number; sy: number; tx0: number; ty0: number; p: [number, number]; moved: boolean }
    | { kind: "done" }
    | null
  >(null);
  const form0 = {
    kicker_cm: String(meta0.kicker_cm ?? ""),
    dummy_cm: String(meta0.dummy_cm ?? "160"),
    ball: String(meta0.ball ?? "5"),
    goal: String(meta0.goal ?? "adult"),
    pitch: String(meta0.pitch ?? "adult"),
  };
  const [form, setForm] = useState(form0);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgReady, setImgReady] = useState(0);
  const [aspect, setAspect] = useState(16 / 9);
  const url = imageUrl(frame);
  const moving = Number((k.data ?? {}).camera_motion_px) > 4;
  /** 킥 앞뒤 짧은 영상 (Mac 이 올린 것). 공이 발에 가린 기준 장면 대신 공이 잘 보이는 장면에서 찍게 한다 */
  const clip = ((k.data ?? {}).clip as Clip | null | undefined) ?? null;
  const clipUrl = clip ? imageUrl(clip.imageId) : null;
  const vidRef = useRef<HTMLVideoElement>(null);
  useVideoWakeup(vidRef, clipUrl);
  /** 짧은 영상의 몇 번째 장면을 보는 중인지 (null = 사진: 기준 장면이나 고른 장면) */
  const [clipI, setClipI] = useState<number | null>(null);
  const [clipReady, setClipReady] = useState(false);
  /** 도구별로 점을 찍은 장면의 원본 프레임 번호 (기준 장면이면 없음) → Mac 이 기준 장면 좌표로 옮긴다 */
  const [toolFrames, setToolFrames] = useState<Partial<Record<Tool, number>>>({});
  const refFrame = Number((k.data ?? {}).ref_frame);
  /** 영상 장면을 처음 열 때: 기준 장면과 같은 때 (모르면 킥 조금 전) */
  const clipStartI = clip
    ? Math.max(0, Math.min(clip.count - 1, Number.isFinite(refFrame) ? Math.round((refFrame - clip.start) / clip.step) : Math.round(clip.count * 0.75)))
    : 0;
  /** 지금 보이는 장면의 원본 프레임 번호. 기준 장면이면 null */
  const curFrameNo = (): number | null => {
    if (clipI !== null && clip) return clip.start + clipI * clip.step;
    const n = frames.find((f) => f.imageId === frame)?.n ?? -1;
    return n >= 0 ? n : null;
  };
  const markFrame = (t: Tool) => {
    const n = curFrameNo();
    setToolFrames((o) => {
      const next = { ...o };
      if (n === null) delete next[t];
      else next[t] = n;
      return next;
    });
  };
  /** 짧은 영상의 i 번째 장면으로 (null 이면 사진으로 돌아간다) */
  const showClip = (i: number | null) => {
    if (i === null || !clip) {
      setClipI(null);
      return;
    }
    const j = Math.max(0, Math.min(clip.count - 1, Math.round(i)));
    setClipI(j);
    const v = vidRef.current;
    if (v) {
      v.pause();
      v.currentTime = (j + 0.5) / clip.fps;
    }
  };

  // 모달이 열려 있는 동안 뒤 화면이 같이 스크롤되지 않게
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      if (loupeTimer.current) window.clearTimeout(loupeTimer.current);
    };
  }, []);

  // 아이폰: 길게 누르면 뜨는 선택·복사 메뉴, 사진 속 물체 들어올리기를 막는다 (실제 앱과 같음).
  // React 의 터치 이벤트는 passive 라 preventDefault 가 안 먹으므로 직접 단다.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const stop = (e: Event) => {
      if (e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", stop, { passive: false });
    el.addEventListener("touchmove", stop, { passive: false });
    el.addEventListener("contextmenu", stop);
    el.addEventListener("selectstart", stop);
    el.addEventListener("dragstart", stop);
    return () => {
      el.removeEventListener("touchstart", stop);
      el.removeEventListener("touchmove", stop);
      el.removeEventListener("contextmenu", stop);
      el.removeEventListener("selectstart", stop);
      el.removeEventListener("dragstart", stop);
    };
  }, [url]);

  /** 장면·도구를 바꾸면 확대는 원래대로 (골대 보던 확대로 공을 찾지 않게) */
  const pickTool = (t: Tool) => {
    setTool(t);
    setView({ z: 1, tx: 0, ty: 0 });
  };
  const pickFrame = (id: string) => {
    setFrame(id);
    setClipI(null);
    setView({ z: 1, tx: 0, ty: 0 });
  };

  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setAspect(img.width / Math.max(1, img.height));
      setImgReady((n) => n + 1);
    };
    img.src = url;
  }, [url]);

  // 사진 + 찍은 점 + 돋보기
  useEffect(() => {
    const img = imgRef.current;
    const c = canvas.current;
    const v = vidRef.current;
    // 짧은 영상의 장면을 보는 중이면 영상에서, 아니면 사진에서 그린다 (좌표는 둘 다 기준 장면 폭 coordW 기준)
    const fromClip = clipI !== null && !!v && v.readyState >= 2 && v.videoWidth > 0;
    const src: HTMLImageElement | HTMLVideoElement | null = fromClip ? v : img;
    if (!src || !c) return;
    const W = fromClip ? v!.videoWidth : img!.width;
    const Hh = fromClip ? v!.videoHeight : img!.height;
    c.width = W;
    c.height = Hh;
    const x = c.getContext("2d")!;
    x.drawImage(src, 0, 0, W, Hh);
    const s = W / coordW;
    const u = W / 640;
    x.lineWidth = 2 * u;
    for (const t of ["goal", "ball", "kicker"] as Tool[]) {
      const list = ptsOf(t);
      x.strokeStyle = x.fillStyle = COLOR[t];
      if (t === "goal") {
        // 같은 기둥·크로스바 위의 점끼리만 잇는다
        for (const [a, b] of goalSides(goalPts, goalModes)) {
          x.beginPath();
          x.moveTo(a[0] * s, a[1] * s);
          x.lineTo(b[0] * s, b[1] * s);
          x.stroke();
        }
      } else if (list.length > 1) {
        x.beginPath();
        list.forEach((q, i) => q && (i ? x.lineTo(q[0] * s, q[1] * s) : x.moveTo(q[0] * s, q[1] * s)));
        x.stroke();
      }
      list.forEach((q, i) => {
        if (!q) return;
        const [px, py] = q;
        x.fillStyle = t === "goal" && goalModes[i] === "edge" ? EDGE_COLOR : COLOR[t];
        x.beginPath();
        x.arc(px * s, py * s, 3.5 * u, 0, 7);
        x.fill();
        x.fillStyle = "#000";
        x.font = `bold ${9 * u}px sans-serif`;
        x.fillText(String(i + 1), px * s + 4 * u, py * s - 4 * u);
      });
    }
    const L = loupe.current;
    const lc = L?.getContext("2d");
    if (L && lc && loupeAt) {
      // 실제 앱과 같은 확대경: 화면에서 약 30px 를 키워 보여 주고(확대 중이면 그만큼 더 좁게), 가운데 십자 = 점이 놓이는 곳
      const p = loupeAt.p;
      lc.fillStyle = "#000";
      lc.fillRect(0, 0, L.width, L.height);
      const cw = c.getBoundingClientRect().width || 1;
      const half = Math.max(6, 15 * (W / cw));
      const sc = L.width / (half * 2);
      lc.imageSmoothingEnabled = false;
      lc.drawImage(src, p[0] * s - half, p[1] * s - half, half * 2, half * 2, 0, 0, L.width, L.height);
      lc.save();
      lc.translate(L.width / 2, L.height / 2);
      lc.scale(sc, sc);
      lc.translate(-p[0] * s, -p[1] * s);
      lc.strokeStyle = "rgba(255,61,240,0.7)";
      lc.lineWidth = 1 / sc;
      for (const [a, b] of goalSides(goalPts, goalModes)) {
        lc.beginPath();
        lc.moveTo(a[0] * s, a[1] * s);
        lc.lineTo(b[0] * s, b[1] * s);
        lc.stroke();
      }
      lc.restore();
      const m = L.width / 2;
      lc.strokeStyle = "#39FF14";
      lc.lineWidth = 2;
      lc.beginPath();
      lc.moveTo(m, 0);
      lc.lineTo(m, m - 6);
      lc.moveTo(m, m + 6);
      lc.lineTo(m, L.height);
      lc.moveTo(0, m);
      lc.lineTo(m - 6, m);
      lc.moveTo(m + 6, m);
      lc.lineTo(L.width, m);
      lc.stroke();
      lc.fillStyle = "#39FF14";
      lc.fillRect(m - 1.5, m - 1.5, 3, 3);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ptsOf 는 아래 상태들로만 정해진다
  }, [imgReady, pts, goalPts, goalModes, coordW, loupeAt, view, clipI, clipReady]);

  /** 기준 장면의 세로 크기 (좌표 단위) */
  const coordH = coordW / aspect;
  // 화면 좌표 → 기준 장면 좌표 (확대해도 캔버스의 화면 위치로 계산하므로 그대로 맞다)
  const toCoord = (clientX: number, clientY: number): [number, number] | null => {
    const c = canvas.current;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return [((clientX - r.left) / r.width) * coordW, ((clientY - r.top) / r.width) * coordW];
  };
  /** 화면 1px 이 기준 장면 좌표로 몇인지 (확대하면 작아진다) */
  const perScreenPx = () => coordW / Math.max(1, canvas.current?.getBoundingClientRect().width ?? 1);

  /** 확대·이동 범위 안으로 */
  const clampView = (v: View): View => {
    const b = boxRef.current;
    if (!b) return v;
    const w = b.clientWidth;
    const h = b.clientHeight;
    const z = Math.min(ZOOMS[ZOOMS.length - 1], Math.max(1, v.z));
    return { z, tx: Math.min(0, Math.max(w - w * z, v.tx)), ty: Math.min(0, Math.max(h - h * z, v.ty)) };
  };
  /** 기준 좌표 한 점(없으면 가운데)을 상자 가운데에 두고 z 배로 */
  const zoomTo = (z: number, at?: [number, number] | null) => {
    const b = boxRef.current;
    if (!b) return;
    const w = b.clientWidth;
    const h = b.clientHeight;
    const cx = at ? (at[0] / coordW) * w : w / 2;
    const cy = at ? (at[1] / coordH) * h : h / 2;
    setView(clampView({ z, tx: w / 2 - cx * z, ty: h / 2 - cy * z }));
  };
  /** 확대 버튼이 가운데로 둘 곳: 지금 도구의 마지막 점 → 화면 가운데 */
  const stepZoom = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= view.z - 0.01);
    const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? 0 : i) + dir))];
    const known = ptsOf(tool).filter((q): q is [number, number] => !!q);
    zoomTo(next, next > 1 ? known[known.length - 1] : null);
  };

  /** 확대경 보이기: 점이 상자 오른쪽 반이면 왼쪽 위에. holdMs 뒤 사라짐 */
  const showLoupe = (p: [number, number] | null, holdMs = 0) => {
    if (loupeTimer.current) window.clearTimeout(loupeTimer.current);
    loupeTimer.current = null;
    if (!p) {
      setLoupeAt(null);
      return;
    }
    const c = canvas.current;
    const b = boxRef.current;
    let left = false;
    if (c && b) {
      const r = c.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      left = r.left + (p[0] / coordW) * r.width > br.left + br.width / 2;
    }
    setLoupeAt({ p, left });
    if (holdMs) loupeTimer.current = window.setTimeout(() => setLoupeAt(null), holdMs);
  };

  /** 지금 도구에 새 점 찍기. 다 찍었으면 -1. 골대 네 차례를 다 정하면 공으로 넘어간다 */
  const placePoint = (p: [number, number]): number => {
    const cur = ptsOf(tool);
    if (cur.length >= NEED[tool]) return -1;
    const idx = cur.length;
    if (tool === "goal") {
      const nextModes = [...goalModes, goalStep];
      setGoalModes(nextModes);
      setGoalStep("corner");
      const nextPts = [...goalPts, p];
      if (nextPts.length === 4 && goalTapsOk(nextPts, nextModes) && (pts.ball?.length ?? 0) < NEED.ball) {
        // 실제 앱처럼 골대를 다 찍으면 다음(멈춘 공) 차례 — 손을 뗄 때 넘어간다 (끌어 맞추는 동안은 그대로)
        advanceToBall.current = true;
      }
    }
    setPtsOf(tool, (old) => [...old, p]);
    markFrame(tool);
    return idx;
  };
  const startDrag = (t: Tool, idx: number, p: [number, number], e: { clientX: number; clientY: number }) => {
    setDrag({ tool: t, idx, sx: e.clientX, sy: e.clientY, px: p[0], py: p[1] });
    markFrame(t);
    showLoupe(p);
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터여도 그대로 진행
    }
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // 두 손가락: 확대·이동 (찍던 점은 그 자리에 둔다)
    if (touches.current.size === 2) {
      const [a, b] = [...touches.current.values()];
      const box = boxRef.current?.getBoundingClientRect();
      setDrag(null);
      showLoupe(null);
      gesture.current = {
        kind: "pinch",
        d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        z0: view.z,
        cx: (a.x + b.x) / 2 - (box?.left ?? 0),
        cy: (a.y + b.y) / 2 - (box?.top ?? 0),
        tx0: view.tx,
        ty0: view.ty,
      };
      return;
    }
    if (touches.current.size > 2) return;
    const p = toCoord(e.clientX, e.clientY);
    if (!p) return;
    // 지금 도구의 이미 찍은 점 근처면 그 점을 (느리게) 옮기기 — 다른 도구 점은 건드리지 않는다
    let idx = -1;
    let best = GRAB_PX * perScreenPx();
    ptsOf(tool).forEach((q, i) => {
      if (!q) return;
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < best) {
        best = d;
        idx = i;
      }
    });
    if (idx >= 0) {
      startDrag(tool, idx, ptsOf(tool)[idx] as [number, number], e);
      gesture.current = null;
      return;
    }
    if (view.z > 1.01) {
      // 확대 중: 톡 누르면 점, 끌면 화면 이동 (손을 뗄 때 정한다)
      gesture.current = { kind: "press", sx: e.clientX, sy: e.clientY, tx0: view.tx, ty0: view.ty, p, moved: false };
      return;
    }
    // 원래 크기: 누른 곳에 점을 찍고, 누른 채 움직이면 느리게 맞춘다
    gesture.current = null;
    const ni = placePoint(p);
    if (ni >= 0) startDrag(tool, ni, p, e);
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!touches.current.has(e.pointerId)) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (g?.kind === "pinch") {
      if (touches.current.size < 2) return;
      const [a, b] = [...touches.current.values()];
      const box = boxRef.current?.getBoundingClientRect();
      const z = Math.min(ZOOMS[ZOOMS.length - 1], Math.max(1, (g.z0 * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0));
      const mx = (a.x + b.x) / 2 - (box?.left ?? 0);
      const my = (a.y + b.y) / 2 - (box?.top ?? 0);
      const ux = (g.cx - g.tx0) / g.z0;
      const uy = (g.cy - g.ty0) / g.z0;
      setView(clampView({ z, tx: mx - ux * z, ty: my - uy * z }));
      return;
    }
    if (g?.kind === "press") {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (!g.moved && Math.hypot(dx, dy) < 8) return;
      g.moved = true;
      setView(clampView({ z: view.z, tx: g.tx0 + dx, ty: g.ty0 + dy }));
      return;
    }
    if (!drag) return;
    const kf = perScreenPx() * FINE;
    const p: [number, number] = [
      Math.min(coordW, Math.max(0, drag.px + (e.clientX - drag.sx) * kf)),
      Math.min(coordH, Math.max(0, drag.py + (e.clientY - drag.sy) * kf)),
    ];
    setPtsOf(drag.tool, (old) => old.map((q, i) => (i === drag.idx ? p : q)));
    showLoupe(p);
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    finishUp(e);
    if (advanceToBall.current && !touches.current.size) {
      advanceToBall.current = false;
      pickTool("ball");
    }
  };
  const finishUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    touches.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === "pinch") {
      // 한 손가락이 남아 있어도 손을 다 뗄 때까지는 아무것도 하지 않는다
      gesture.current = touches.current.size ? { kind: "done" } : null;
      return;
    }
    if (g?.kind === "done") {
      if (!touches.current.size) gesture.current = null;
      return;
    }
    if (g?.kind === "press") {
      gesture.current = null;
      if (!g.moved && placePoint(g.p) >= 0) showLoupe(g.p, 1500);
      return;
    }
    if (drag) {
      const q = ptsOf(drag.tool)[drag.idx];
      showLoupe(q ?? null, 1200);
    }
    setDrag(null);
  };

  const n = ptsOf(tool).length;
  const step = tool === "goal" && goalStep === "edge" && n < 4 ? EDGE_STEPS[n] : HINT[tool][n];
  const hint = n < NEED[tool] ? `${n + 1}/${NEED[tool]} · ${step} 을 누르세요` : "다 찍었습니다. 점을 끌어 고치거나 저장하세요.";
  const kickerReady = use === "yes" || (use === "goal" && goalPts.length === 4 && goalTapsOk(goalPts, goalModes));
  const tools: Tool[] = use === "never" ? ["goal", "ball"] : ["goal", "ball", "kicker"];
  const goalOk = goalPts.length === 0 || goalTapsOk(goalPts, goalModes);
  /** 골대 차례 하나 지우기 / 전부 지우기 */
  const popPoint = () => {
    if (tool === "goal") setGoalModes((m) => m.slice(0, goalPts.length - 1));
    setPtsOf(tool, (o) => o.slice(0, -1));
    setGoalStep("corner");
  };
  const clearTool = () => {
    if (tool === "goal") setGoalModes([]);
    setToolFrames((o) => {
      const next = { ...o };
      delete next[tool];
      return next;
    });
    setPtsOf(tool, () => []);
    setGoalStep("corner");
  };
  const skipGoal = () => {
    if (goalPts.length >= 4) return;
    setGoalPts((o) => [...o, null]);
    setGoalModes((m) => [...m, "none"]);
    setGoalStep("corner");
  };

  const save = async () => {
    setErr(null);
    const clicks: Record<string, unknown> = {};
    if (pts.kicker?.length === 2 && kickerReady) clicks.kicker = pts.kicker;
    if (goalPts.length === 4) {
      if (!goalTapsOk(goalPts, goalModes)) {
        setErr(GOAL_TOO_LITTLE);
        return;
      }
      if (goalModes.every((m) => m === "corner")) clicks.goal = goalPts;
      else {
        // 골대 일부만: 보이는 모서리(안 보이면 null) + 기둥·크로스바가 보이는 끝 → Mac 이 refauto 의 '골대 일부' 보정으로 계산
        const gi = goalInput(goalPts, goalModes);
        clicks.goal_partial = { corners: gi.goal, lines: gi.lines };
      }
    }
    if (pts.ball?.length === 2) {
      const [a, b] = pts.ball;
      clicks.ball = [a[0], a[1], 2 * Math.hypot(b[0] - a[0], b[1] - a[1])];
    }
    // 기준 장면이 아닌 장면에 찍은 도구는 그 장면 번호를 함께 (손으로 든 영상은 Mac 이 기준 장면 좌표로 옮긴다)
    const fr: Record<string, number> = {};
    for (const t of ["goal", "ball", "kicker"] as Tool[]) {
      const has = t === "goal" ? !!(clicks.goal || clicks.goal_partial) : !!clicks[t];
      if (has && toolFrames[t] !== undefined) fr[t] = toolFrames[t]!;
    }
    if (Object.keys(fr).length) clicks.frames = fr;
    for (const t of ["kicker", "goal", "ball"] as Tool[]) {
      const m = ptsOf(t).length;
      if (m > 0 && m < NEED[t]) {
        setErr(`${TOOL_KO[t]} 점을 ${NEED[t]}개 모두 찍거나 지우세요.`);
        return;
      }
    }
    if (pts.kicker?.length === 2 && !kickerReady) {
      setErr("키커 점은 골대 네 차례를 모두 찍어야 쓰입니다. 골대를 찍거나 키커 점을 지우세요.");
      return;
    }
    if (clicks.kicker && !form.kicker_cm) {
      setErr("키커 키(cm)를 입력하세요.");
      return;
    }
    const meta = {
      kicker_cm: form.kicker_cm ? Number(form.kicker_cm) : undefined,
      dummy_cm: form.dummy_cm ? Number(form.dummy_cm) : undefined,
      ball: Number(form.ball),
      goal: form.goal,
      pitch: form.pitch,
    };
    if (!Object.keys(clicks).length && JSON.stringify(form) === JSON.stringify(form0)) {
      setErr("바꾼 것이 없습니다. 점을 찍거나 값을 바꾼 뒤 저장하세요.");
      return;
    }
    setSaving(true);
    await onSave(meta, clicks);
    setSaving(false);
  };

  const field = "w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2.5 text-base sm:text-sm text-white";

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-stretch sm:items-center justify-center sm:p-6" role="dialog" aria-modal="true">
      <div className="bg-[#0d1117] sm:border border-white/10 sm:rounded-2xl w-full max-w-6xl h-full sm:h-auto sm:max-h-[95vh] overflow-y-auto overscroll-contain lg:grid lg:grid-cols-[1fr_320px]">
        {/* 사진: 휴대폰에서는 위에 붙어 있어 아래 입력을 하면서도 보인다 */}
        <div className="safe-sticky sticky top-0 z-10 bg-black lg:static">
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm lg:hidden">
            <span className="font-semibold truncate">
              {item.video.file} · 킥{k.kick}
            </span>
            <button onClick={onClose} aria-label="닫기" className="shrink-0 rounded-lg border border-white/15 p-2">
              <X size={16} />
            </button>
          </div>
          {/* 세로·정사각 영상도 화면 절반을 넘지 않게: 가로폭을 높이 한도에 맞춰 줄인다 (비율 유지 → 클릭 좌표가 정확) */}
          {/* 길게 눌러도 선택·복사 메뉴가 뜨지 않게(no-callout + 터치 기본 동작 막기). 두 손가락·확대 버튼으로 키우고, 키운 상태에서 빈 곳을 끌면 이동 */}
          <div
            ref={boxRef}
            className="no-callout relative mx-auto overflow-hidden"
            style={{ width: `min(100%, calc(48vh * ${aspect.toFixed(4)}))` }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="origin-top-left" style={view.z > 1 ? { transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.z})` } : undefined}>
              {url ? (
                <canvas
                  ref={canvas}
                  onPointerDown={onDown}
                  onPointerMove={onMove}
                  onPointerUp={onUp}
                  onPointerCancel={onUp}
                  onContextMenu={(e) => e.preventDefault()}
                  className="block w-full h-auto touch-none cursor-crosshair"
                />
              ) : (
                <div className="aspect-video flex items-center justify-center">
                  <Loader2 className="animate-spin text-gray-600" />
                </div>
              )}
            </div>
            <canvas
              ref={loupe}
              width={240}
              height={240}
              className={`pointer-events-none absolute top-2 z-10 ${loupeAt?.left ? "left-2" : "right-2"} h-28 w-28 rounded-full border-2 border-white/70 shadow-lg shadow-black/60 ${loupeAt ? "" : "hidden"}`}
            />
          </div>
          {clip && (
            <>
              {/* 화면에는 캔버스로 그린다. 아이폰은 display:none 영상의 장면을 안 올리므로 1px 로 숨겨 둔다 */}
              <video
                ref={vidRef}
                src={clipUrl ?? undefined}
                muted
                playsInline
                preload="auto"
                disablePictureInPicture
                onLoadedData={() => setClipReady(true)}
                onSeeked={() => setImgReady((n) => n + 1)}
                className="pointer-events-none absolute h-px w-px opacity-0"
              />
              <div className="flex items-center gap-2 px-3 py-1.5 text-xs text-gray-300">
                <button
                  type="button"
                  onClick={() => showClip(clipI === null ? clipStartI : null)}
                  disabled={!clipReady}
                  className={`shrink-0 rounded-lg border px-2.5 h-10 ${clipI !== null ? "border-[var(--color-neon-green)] text-[var(--color-neon-green)]" : "border-white/15"} disabled:opacity-40`}
                >
                  {clipI === null ? (clipReady ? "영상 장면" : "영상 받는 중…") : "기준 장면"}
                </button>
                <button
                  type="button"
                  aria-label="한 장면 앞"
                  onClick={() => showClip((clipI ?? clipStartI) - 1)}
                  disabled={!clipReady}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/15 disabled:opacity-40"
                >
                  <ChevronLeft size={16} />
                </button>
                <input
                  type="range"
                  min={0}
                  max={clip.count - 1}
                  value={clipI ?? clipStartI}
                  disabled={!clipReady}
                  onChange={(e) => showClip(Number(e.target.value))}
                  className="min-w-0 flex-1 accent-[var(--color-neon-green)]"
                  aria-label="영상 장면 고르기"
                />
                <button
                  type="button"
                  aria-label="한 장면 뒤"
                  onClick={() => showClip((clipI ?? clipStartI) + 1)}
                  disabled={!clipReady}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/15 disabled:opacity-40"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </>
          )}
          <div className="flex items-center gap-2 px-3 py-1.5 text-xs sm:text-sm text-gray-200 bg-white/5">
            <span className="min-w-0 flex-1 break-keep">
              {hint}
              {(k.data as { archived?: boolean } | null)?.archived && !clip ? (
                <span className="block text-[11px] text-gray-400">짧은 영상·다른 장면은 SD카드에 보관됨 — 되살리면 다시 올라와요</span>
              ) : null}
            </span>
            <button
              type="button"
              onClick={() => stepZoom(-1)}
              disabled={view.z <= 1.01}
              aria-label="사진 작게"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/15 disabled:opacity-40"
            >
              <ZoomOut size={16} />
            </button>
            <span className="w-7 shrink-0 text-center font-mono text-[11px] text-gray-300">{view.z.toFixed(view.z % 1 ? 1 : 0)}×</span>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              disabled={view.z >= ZOOMS[ZOOMS.length - 1] - 0.01}
              aria-label="사진 크게"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/15 disabled:opacity-40"
            >
              <ZoomIn size={16} />
            </button>
          </div>
          {frames.length > 1 && !moving && (
            <div className="flex gap-2 overflow-x-auto px-3 py-2">
              {frames.map((f) => (
                <button
                  key={f.imageId}
                  onClick={() => pickFrame(f.imageId)}
                  className={`shrink-0 rounded border px-3 py-1.5 text-xs ${f.imageId === frame ? "border-[var(--color-neon-green)] text-[var(--color-neon-green)]" : "border-white/15 text-gray-400"}`}
                >
                  {f.n < 0 ? "기준 장면" : `${f.n}번 프레임`}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 flex flex-col gap-3 text-sm">
          <div className="hidden lg:block font-semibold break-all">
            {item.video.file} · 킥{k.kick}
          </div>
          <div className={`grid gap-2 ${tools.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
            {tools.map((t) => (
              <button
                key={t}
                disabled={t === "kicker" && !kickerReady}
                onClick={() => pickTool(t)}
                className={`rounded-lg border px-2 py-2.5 text-center disabled:opacity-50 ${tool === t ? "border-[var(--color-neon-green)] text-white" : "border-white/15 text-gray-300"}`}
              >
                <span className="block font-semibold" style={{ color: COLOR[t] }}>
                  {TOOL_KO[t]}
                </span>
                <span className="block text-[11px] text-gray-400">
                  {t === "kicker" && !kickerReady ? "골대 먼저" : `${ptsOf(t).length}/${NEED[t]}점`}
                </span>
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button onClick={popPoint} disabled={!n} className="flex-1 rounded-lg border border-white/15 px-3 py-2 disabled:opacity-40">
              마지막 점 지우기
            </button>
            <button onClick={clearTool} disabled={!n} className="flex-1 rounded-lg border border-white/15 px-3 py-2 disabled:opacity-40">
              {TOOL_KO[tool]} 다시
            </button>
          </div>
          {tool === "goal" && n < 4 && (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setGoalStep((m) => (m === "edge" ? "corner" : "edge"))}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs ${goalStep === "edge" ? "border-[#ff9f1c] bg-[#ff9f1c]/15 text-[#ff9f1c]" : "border-white/15 text-gray-300"}`}
              >
                <Scissors size={14} /> {goalStep === "edge" ? "모서리가 보이면 다시 누르기" : "가려짐·화면 밖 — 보이는 끝 찍기"}
              </button>
              <button onClick={skipGoal} className="flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-xs text-gray-300">
                <EyeOff size={14} /> 아예 안 보임
              </button>
            </div>
          )}
          {tool === "goal" && n === 4 && !goalOk && <p className="text-xs text-yellow-200">{GOAL_TOO_LITTLE}</p>}
          <p className="text-xs text-gray-400">
            {tool === "goal"
              ? "골대: 왼아래 → 오른아래 → 오른위 → 왼위 (파이프 중심). 모서리가 가려지거나 화면 밖이면 '보이는 끝 찍기'(주황 점) 또는 '아예 안 보임'. 기둥 하나는 땅~꼭대기가 있어야 합니다."
              : tool === "ball"
                ? `멈춘 공: 중심 → 가장자리. 대충 누른 뒤 끌면 돋보기로 맞출 수 있습니다.${clip ? " 공이 가려 있으면 '영상 장면'에서 공이 잘 보이는 장면을 골라 찍으세요." : ""}`
                : "키커: 곧게 선 장면에서 발바닥 → 머리 꼭대기. 아래에 키를 입력하세요."}
            {!moving && frames.length > 1 && tool === "kicker" ? " 사진 아래에서 장면을 고를 수 있습니다." : ""}
            {moving && clip ? " 손으로 든 영상은 한 도구의 점을 모두 같은 장면에서 찍어 주세요 (Mac 이 기준 장면에 맞춰 옮깁니다)." : ""}
          </p>
          {use === "never" && (
            <p className="rounded-lg bg-white/5 px-3 py-2 text-xs text-gray-300">이 킥은 앱 측정으로 재서 키커의 발·머리와 키, 더미, 경기장 선은 쓰지 않습니다.</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            {(use === "never"
              ? []
              : ([
                  ["kicker_cm", "키커 키 (cm)"],
                  ["dummy_cm", "더미 높이 (cm)"],
                ] as const)
            ).map(([key, label]) => (
              <label key={key} className="flex flex-col gap-1 text-gray-400">
                {label}
                <input type="number" inputMode="numeric" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={field} />
              </label>
            ))}
            <label className="flex flex-col gap-1 text-gray-400">
              골대
              <select value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} className={field}>
                <option value="adult">성인 7.32×2.44</option>
                <option value="youth">유소년 5×2</option>
                <option value="futsal">풋살 3×2</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-gray-400">
              공
              <select value={form.ball} onChange={(e) => setForm({ ...form, ball: e.target.value })} className={field}>
                <option value="5">5호</option>
                <option value="4">4호</option>
                <option value="3">3호</option>
              </select>
            </label>
            {use !== "never" && (
              <label className="col-span-2 flex flex-col gap-1 text-gray-400">
                경기장 선
                <select value={form.pitch} onChange={(e) => setForm({ ...form, pitch: e.target.value })} className={field}>
                  <option value="adult">성인 규격 선 사용</option>
                  <option value="none">사용 안 함</option>
                </select>
              </label>
            )}
          </div>
          {err && <div className="text-red-300">{err}</div>}
          <div className="sticky bottom-0 -mx-4 -mb-4 mt-1 flex gap-2 border-t border-white/10 bg-[#0d1117] p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              onClick={() => void save()}
              disabled={saving}
              className="flex-1 rounded-lg bg-[var(--color-neon-green)] text-black px-4 py-3 font-semibold disabled:opacity-60"
            >
              {saving ? "저장 중…" : "저장 (Mac 에서 다시 계산)"}
            </button>
            <button onClick={onClose} className="rounded-lg border border-white/15 px-4 py-3">
              닫기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
