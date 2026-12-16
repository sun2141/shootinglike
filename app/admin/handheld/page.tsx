"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ChevronDown, Image as ImageIcon, Loader2, Printer, RefreshCw, Share2, X } from "lucide-react";
import HandheldDiagram from "@/components/admin/HandheldDiagram";
import { GROUPS, ITEMS, OK_ERR, type Features, type ItemResult, type Overrides } from "@/lib/handheld-tests";

/**
 * 손촬영 테스트 체크리스트. 영상은 지금처럼 USB 영상 폴더 맨 위에 넣으면 Mac 워커가 분석해 올리고,
 * 이 화면을 열 때 항목별로 자동으로 나뉜다 (규칙: lib/handheld-tests.ts).
 */

const TOKEN_KEY = "freekickAdminReferenceToken";
type Data = { features: Features[]; results: ItemResult[]; unplaced: string[]; overrides: Overrides };

const STATUS_KO: Record<string, string> = {
  A: "확정",
  B: "추정",
  manual: "수동 확정",
  review: "확인 필요",
  not_measurable: "측정 불가",
  auto_excluded: "자동 제외",
  rejected: "제외",
};

const VERDICT: Record<ItemResult["verdict"], { label: string; cls: string }> = {
  todo: { label: "할 일", cls: "border border-white/15 text-gray-400" },
  doing: { label: "진행 중", cls: "bg-sky-400/15 text-sky-300" },
  good: { label: "잘 됨", cls: "bg-[#39FF14]/15 text-[#39FF14]" },
  mixed: { label: "반반", cls: "bg-[#ffc53d]/15 text-[#ffc53d]" },
  bad: { label: "잘 안 됨", cls: "bg-red-400/15 text-red-300" },
};

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}
function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

function pct(x: number | null) {
  return x === null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`;
}

/** 영상 특징 한 줄: 손 23px · 대각선 38° · 6.2m · 1.2m 높이 · 60fps 가로 · 골대 일부 */
function featLine(f: Features) {
  const p: string[] = [];
  if (f.handheld === null) p.push("흔들림 모름");
  else p.push(f.handheld ? `손 ${Math.round(f.motion ?? 0)}px` : "고정");
  if (f.angle !== null) p.push(f.angle < 20 ? `바로 뒤 ${Math.round(f.angle)}°` : f.angle < 60 ? `대각선 ${Math.round(f.angle)}°` : `옆 ${Math.round(f.angle)}°`);
  if (f.dist !== null) p.push(`${f.distFromBall ? "약 " : ""}${f.dist.toFixed(1)}m`);
  if (f.camH !== null) p.push(`높이 ${f.camH.toFixed(1)}m`);
  if (f.fps) p.push(`${Math.round(f.fps)}fps`);
  if (f.portrait !== null) p.push(f.portrait ? "세로" : "가로");
  if (f.fov !== null) p.push(f.fov < 50 ? "줌" : f.fov > 95 ? "광각" : "1배");
  if (f.goal) p.push({ full: "골대 전체", partial: "골대 일부", none: "골대 없음" }[f.goal]);
  return p.join(" · ");
}

export default function HandheldTestsPage() {
  const stored = useSyncExternalStore(subscribe, readToken, () => null);
  const token = stored ?? "";
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [old, setOld] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [img, setImg] = useState<{ id: string; url: string | null } | null>(null);

  const headers = useCallback(
    (): Record<string, string> => ({ "Content-Type": "application/json", ...(token ? { "x-admin-token": token } : {}) }),
    [token]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/handheld${old ? "?old=1" : ""}`, { headers: headers(), cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(res.status === 401 ? "토큰이 맞지 않습니다. 관리자 대시보드에서 토큰을 넣어 주세요." : j?.error);
      setData(j);
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "불러오지 못했습니다.");
    }
    setLoading(false);
  }, [headers, old]);

  useEffect(() => {
    if (stored === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 처음 열 때·'예전 영상 포함'을 바꿀 때 불러오기
    void load();
  }, [stored, load]);

  const edit = async (body: Record<string, unknown>) => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/handheld", { method: "POST", headers: headers(), body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json())?.error ?? "저장하지 못했습니다.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했습니다.");
      setLoading(false);
    }
  };

  const showImage = async (id: string) => {
    setImg({ id, url: null });
    try {
      const res = await fetch(`/api/admin/refauto/image/${id}`, { headers: headers() });
      if (!res.ok) throw new Error();
      setImg({ id, url: URL.createObjectURL(await res.blob()) });
    } catch {
      setImg(null);
      setError("확인 이미지를 불러오지 못했습니다.");
    }
  };

  const byVideo = useMemo(() => new Map((data?.features ?? []).map((f) => [f.videoId, f])), [data]);
  const byItem = useMemo(() => new Map((data?.results ?? []).map((r) => [r.id, r])), [data]);
  const doneN = data?.results.filter((r) => r.done).length ?? 0;
  const autoItems = ITEMS.filter((i) => i.rule);

  return (
    <div className="safe-top min-h-screen px-4 py-6 sm:p-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <header className="flex items-center justify-between">
          <Link href="/admin" className="flex items-center gap-2 text-sm text-gray-400 hover:text-white">
            <ArrowLeft size={18} /> 대시보드
          </Link>
          <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const url = `${window.location.origin}/share/handheld`;
              if (navigator.share) void navigator.share({ title: "손촬영 테스트 체크리스트", url }).catch(() => {});
              else void navigator.clipboard?.writeText(url).then(() => setNotice(`공유 주소를 복사했어요: ${url}`));
            }}
            className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-gray-300 hover:bg-white/5"
          >
            <Share2 size={14} /> 공유
          </button>
          <Link
            href="/admin/handheld/print"
            className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-gray-300 hover:bg-white/5"
          >
            <Printer size={14} /> A4 인쇄
          </Link>
          <button
            onClick={() => void load()}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-gray-300 hover:bg-white/5 disabled:opacity-40"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} 새로고침
          </button>
          </div>
        </header>

        <div>
          <p className="font-mono text-[11px] tracking-[0.25em] text-[var(--color-neon-green)]">HANDHELD TEST</p>
          <h1 className="mt-1 text-2xl font-bold">손촬영 테스트</h1>
          <p className="mt-1 text-sm text-gray-400">
            폰을 손에 들고 찍어도 믿을 만한지, 어떤 구도에서 틀리는지 알아보는 할 일 목록이에요. 영상을 올리면 맞는 항목에 자동으로 들어가요.
          </p>
        </div>

        {/* 진행률 */}
        <section className="glass-card flex flex-col gap-3 p-4">
          <div className="flex items-end justify-between">
            <span className="text-sm text-gray-300">완료한 항목</span>
            <span className="font-mono text-xl font-bold">
              {doneN}
              <span className="text-sm text-gray-500"> / {ITEMS.length}</span>
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-[var(--color-neon-green)] transition-all" style={{ width: `${(doneN / ITEMS.length) * 100}%` }} />
          </div>
          <p className="text-xs text-gray-500">
            {data ? `이 목록에 든 영상 ${data.features.length}개 · 어느 항목에도 안 맞은 영상 ${data.unplaced.length}개` : "불러오는 중…"}
          </p>
        </section>

        {notice && <p className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-gray-200">{notice}</p>}
        {error && <p className="rounded-xl border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm text-red-200">{error}</p>}

        {/* 올리는 법·공통 규칙 */}
        <details className="glass-card group/d p-4">
          <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold [&::-webkit-details-marker]:hidden">
            올리는 법 · 찍을 때 공통 규칙
            <ChevronDown size={16} className="text-gray-500 transition group-open/d:rotate-180" />
          </summary>
          <ol className="mt-3 flex list-decimal flex-col gap-1.5 pl-5 text-sm text-gray-300">
            <li>영상은 지금처럼 USB 영상 폴더 맨 위에 넣어 주세요. Mac이 5분마다 분석해 올리면 여기 항목에 자동으로 들어가요.</li>
            <li>폰에서 Mac으로는 AirDrop이나 케이블로 옮겨 주세요. 카톡으로 보내면 화질이 줄고 촬영 시각이 지워져 삼각대 짝을 못 찾아요.</li>
            <li>한 번에 한 가지 조건만 바꿔요. 나머지는 기본(공 뒤 대각선 30~45°, 5~8m, 가슴 높이, 60fps, 가로, 1배 줌)으로.</li>
            <li>항목마다 같은 조건으로 3번 이상. 영상 하나에 킥 하나, 킥 2초 전부터 공이 골대에 닿을 때까지 찍어요.</li>
            <li>가능하면 삼각대 폰을 옆에 하나 더 세워 같은 킥을 동시에 찍어 주세요. 그 속도가 손촬영의 정답이 돼요.</li>
            <li>판정: 기준(삼각대 짝·레이더)이 2개 넘게 있으면 오차 {Math.round(OK_ERR * 100)}% 안에 든 비율로, 없으면 속도가 나온 비율로 정해요.</li>
          </ol>
        </details>

        <label className="flex items-center gap-2 px-1 text-sm text-gray-400">
          <input type="checkbox" checked={old} onChange={(e) => setOld(e.target.checked)} className="h-4 w-4 accent-[#39FF14]" />
          예전 영상도 포함 (12월 16일 전에 올린 영상)
        </label>

        {GROUPS.map((g) => (
          <section key={g.id} className="flex flex-col gap-2">
            <div className="px-1">
              <h2 className="text-sm font-semibold">{g.title}</h2>
              <p className="text-xs text-gray-500">{g.desc}</p>
            </div>
            <div className="glass-card divide-y divide-white/5 overflow-hidden">
              {ITEMS.filter((i) => i.group === g.id).map((it) => {
                const r = byItem.get(it.id);
                const isOpen = open === it.id;
                const v = VERDICT[r?.verdict ?? "todo"];
                return (
                  <div key={it.id}>
                    <div className="flex items-center gap-3 p-3.5">
                      <button
                        aria-label={r?.done ? "완료" : "할 일"}
                        onClick={() => !it.rule && void edit({ op: "done", item: it.id, value: !r?.manualDone })}
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                          r?.done ? "border-[#39FF14] bg-[#39FF14] text-black" : "border-white/25"
                        } ${it.rule ? "cursor-default" : ""}`}
                      >
                        {r?.done && <Check size={16} strokeWidth={3} />}
                      </button>
                      <button onClick={() => setOpen(isOpen ? null : it.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                        <div className="min-w-0 flex-1">
                          <div className={`font-medium ${r?.done ? "text-gray-400" : ""}`}>{it.title}</div>
                          <div className="text-xs text-gray-500">
                            {it.rule ? `${r?.count ?? 0} / ${it.target}개` : "손으로 체크"}
                            {r && r.count > 0 && ` · 속도 나옴 ${r.measured}`}
                            {r && r.withRef > 0 && ` · 오차 중앙값 ${pct(r.medianAbsErr)}`}
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${v.cls}`}>{v.label}</span>
                        <ChevronDown size={16} className={`shrink-0 text-gray-500 transition ${isOpen ? "rotate-180" : ""}`} />
                      </button>
                    </div>
                    {isOpen && (
                      <div className="flex flex-col gap-3 px-3.5 pb-4 pl-[3.25rem] text-sm">
                        <HandheldDiagram d={it.diagram} className="w-full max-w-md rounded-lg" />
                        <p className="text-gray-200">
                          <span className="text-gray-500">찍는 법 </span>
                          {it.how}
                        </p>
                        <p className="text-gray-400">
                          <span className="text-gray-500">왜 </span>
                          {it.why}
                        </p>
                        {!!r?.videos.length && (
                          <ul className="flex flex-col gap-2">
                            {r.videos.map((id) => {
                              const f = byVideo.get(id);
                              if (!f) return null;
                              const manual = data?.overrides.add?.[id]?.includes(it.id);
                              return (
                                <VideoRow key={id} f={f} onImage={showImage} extra={manual ? "손으로 넣음" : undefined}>
                                  <button
                                    onClick={() => void edit({ op: "remove", item: it.id, videoId: id })}
                                    className="rounded-full border border-white/10 px-2 py-1 text-[11px] text-gray-400 hover:bg-white/5"
                                  >
                                    이 항목 아님
                                  </button>
                                </VideoRow>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}

        {/* 아무 항목에도 안 들어간 영상 */}
        {!!data?.unplaced.length && (
          <section className="flex flex-col gap-2">
            <div className="px-1">
              <h2 className="text-sm font-semibold">항목에 안 들어간 영상</h2>
              <p className="text-xs text-gray-500">
                킥을 못 찾았거나 구도를 계산하지 못한 영상이에요. 어떤 조건으로 찍었는지 알면 직접 골라 넣어 주세요.
              </p>
            </div>
            <ul className="glass-card flex flex-col gap-2 p-3">
              {data.unplaced.map((id) => {
                const f = byVideo.get(id);
                if (!f) return null;
                return (
                  <VideoRow key={id} f={f} onImage={showImage}>
                    <select
                      value=""
                      onChange={(e) => e.target.value && void edit({ op: "add", item: e.target.value, videoId: id })}
                      className="max-w-[9rem] rounded-full border border-white/10 bg-black px-2 py-1 text-[11px] text-gray-300"
                    >
                      <option value="">항목에 넣기…</option>
                      {autoItems.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.title}
                        </option>
                      ))}
                    </select>
                  </VideoRow>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      {img && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3" onClick={() => setImg(null)}>
          <button className="absolute right-3 top-3 rounded-full bg-white/10 p-2" aria-label="닫기">
            <X size={18} />
          </button>
          {img.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- 토큰으로 받은 blob 이미지
            <img src={img.url} alt="확인 이미지" className="max-h-full max-w-full rounded-lg" />
          ) : (
            <Loader2 className="animate-spin" />
          )}
        </div>
      )}
    </div>
  );
}

function VideoRow({ f, onImage, extra, children }: { f: Features; onImage: (id: string) => void; extra?: string; children?: React.ReactNode }) {
  const st = f.status ? STATUS_KO[f.status] ?? f.status : "킥 없음";
  const good = f.measured;
  return (
    <li className="flex flex-col gap-1 rounded-xl border border-white/5 bg-white/[0.03] p-2.5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-gray-300">{f.file}</span>
        <span className={`shrink-0 text-xs ${good ? "text-[#39FF14]" : "text-[#ffc53d]"}`}>
          {st}
          {f.speed !== null && ` · ${f.speed.toFixed(1)} km/h`}
        </span>
      </div>
      <div className="text-[11px] text-gray-500">{featLine(f)}</div>
      {f.ref && (
        <div className="text-[11px] text-sky-300">
          기준 {f.ref.from === "tripod" ? `삼각대(${f.ref.file})` : "레이더"} {f.ref.kmh.toFixed(1)} km/h
          {f.err !== null && ` · 오차 ${pct(f.err)}`}
        </div>
      )}
      {!good && f.reason && <div className="text-[11px] text-gray-500">{f.reason}</div>}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {f.overlayImageId && (
          <button
            onClick={() => onImage(f.overlayImageId as string)}
            className="flex items-center gap-1 rounded-full border border-white/10 px-2 py-1 text-[11px] text-gray-400 hover:bg-white/5"
          >
            <ImageIcon size={12} /> 확인 이미지
          </button>
        )}
        {children}
        {extra && <span className="text-[11px] text-gray-500">{extra}</span>}
      </div>
    </li>
  );
}
