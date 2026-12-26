"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Accuracy, Collector, ErrSummary } from "@/components/admin/overview";
import { ago, useOverview } from "@/components/admin/overview";
import { TokenBox } from "@/components/admin/TokenBox";
import {
  ArrowLeft,
  ArrowUpRight,
  Box,
  ChevronRight,
  Cpu,
  Database,
  ExternalLink,
  Film,
  Gauge,
  Hand,
  ListOrdered,
  Loader2,
  RefreshCw,
  Search,
  Smartphone,
  Target,
  Trophy,
  Video,
  FlaskConical,
} from "lucide-react";

/**
 * 도구와 설정: 관리 화면 바로가기 · 비용 · 데이터 현황 · 자동 분석 자세히. 매일 보는 것은 관리자 홈(/admin)에 있다.
 */

const DB_LIMIT_BYTES = 512 * 1024 * 1024; // Neon 무료 플랜 저장 한도(0.5GB) 기준 참고선

const TARGET_N = 20; // 구도별 이 정도 모이면 평균 치우침을 ±2% 안으로 안다 (레이더 1회 ±6% 기준)
function pct(x: number | null | undefined) {
  return x === null || x === undefined ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`;
}

const VERDICTS: { key: string; label: string; color: string; tab: string }[] = [
  { key: "A", label: "확정", color: "#39FF14", tab: "A" },
  { key: "manual", label: "수동 확정", color: "#8be36f", tab: "manual" },
  { key: "B", label: "추정", color: "#04d9ff", tab: "B" },
  { key: "review", label: "확인 필요", color: "#ffc53d", tab: "review" },
  { key: "not_measurable", label: "측정 불가", color: "#ff6b6b", tab: "not_measurable" },
  { key: "auto_excluded", label: "자동 제외", color: "#9ca3af", tab: "auto_excluded" },
  { key: "rejected", label: "제외", color: "#6b7280", tab: "rejected" },
];

function mb(bytes: number) {
  return bytes >= 1024 * 1024 * 100 ? `${(bytes / 1024 / 1024).toFixed(0)} MB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function AdminMore({ configured, developmentOpen }: { configured: boolean; developmentOpen: boolean }) {
  const { data, error, loading, needToken, token, ready, load } = useOverview(configured);
  const ra = data?.refauto;
  const worker = ra?.worker ?? null;
  // 서버가 현황을 만든 시각 기준 (렌더 중에 Date.now() 를 부르지 않는다)
  const workerAge = worker?.at && data ? (new Date(data.generatedAt).getTime() - new Date(worker.at).getTime()) / 1000 : Infinity;
  const workerState = workerAge < 15 * 60 ? "on" : workerAge < 6 * 3600 ? "idle" : "off";
  const kicks = ra?.kicks ?? {};
  const totalKicks = Object.values(kicks).reduce((a, b) => a + b, 0);
  
  return (
    <div className="safe-top min-h-screen px-4 py-6 sm:p-8">
      <div className="mx-auto w-full max-w-3xl flex flex-col gap-8">
        <header className="flex items-center justify-between">
          <Link href="/admin" className="flex min-h-11 items-center gap-2 text-sm text-gray-400 hover:text-white">
            <ArrowLeft size={18} /> 관리자 홈
          </Link>
          <button
            onClick={() => void load()}
            disabled={loading || needToken}
            className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-gray-300 hover:bg-white/5 disabled:opacity-40"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} 새로고침
          </button>
        </header>

        <div>
          <h1 className="text-2xl font-bold">도구와 설정</h1>
          <p className="mt-1 text-sm text-gray-400">자주 안 쓰는 화면, 비용, 데이터 현황이에요.</p>
        </div>

        <TokenBox configured={configured} developmentOpen={developmentOpen} needToken={needToken} error={error} />

        {/* 관리 화면 */}
        <section className="flex flex-col gap-3">
          <SectionTitle>관리 화면</SectionTitle>
          <div className="glass-card divide-y divide-white/5 overflow-hidden">
            <NavRow href="/admin/field" icon={<Gauge size={18} />} color="var(--color-neon-green)" title="스피드건 현장 기록" desc="스피드건 숫자 넣고 앱과 비교" />
            <NavRow href="/admin/handheld" icon={<Hand size={18} />} color="#ffc53d" title="손촬영 테스트" desc="찍어 볼 구도 할 일 목록 · 올린 영상 자동 분류" />
            <NavRow href="/admin/lab" icon={<Box size={18} />} color="#7dd3fc" title="가상 영상 실험실" desc="정답을 아는 영상으로 측정이 틀리는 조건 찾기" />
            <NavRow href="/admin/refauto" icon={<Video size={18} />} color="var(--color-neon-pink)" title="자동 분석 결과" desc="확정·제외·수정 (골대·공·키커 클릭)" badge={kicks.review ? `확인 ${kicks.review}` : undefined} />
            <NavRow href="/admin/references" icon={<Target size={18} />} color="var(--color-neon-green)" title="레퍼런스 정답표" desc="속도를 아는 클립 업로드·비교" badge="PC 권장" muted />
            <NavRow href="/admin/experiments" icon={<FlaskConical size={18} />} color="#b48cff" title="실험 패키지" desc="야구 공 검출기 — ChatGPT에 올릴 zip 만들기" />
            <NavRow href="/admin/records" icon={<ListOrdered size={18} />} color="var(--color-neon-blue)" title="기록 관리" desc="리더보드 기록 보기·삭제" />
          </div>
        </section>

        {/* 비용 */}
        <section className="flex flex-col gap-3">
          <SectionTitle>이번 달 비용 (DB)</SectionTitle>
          <CostCard token={token} ready={ready && !needToken} />
        </section>

        {/* 데이터베이스 */}
        <section className="flex flex-col gap-3">
          <SectionTitle>데이터베이스 현황</SectionTitle>
          <div className="glass-card p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <IconBox color="var(--color-neon-green)">
                <Database size={18} />
              </IconBox>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">저장 용량</span>
                  <span className="font-mono text-sm">{data ? mb(data.db.bytes) : "–"}</span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/5">
                  <div
                    className="h-full rounded-full bg-[var(--color-neon-green)]"
                    style={{ width: `${data ? Math.min(100, (100 * data.db.bytes) / DB_LIMIT_BYTES) : 0}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-gray-500">Neon Postgres · 0.5GB 참고선 (Launch 플랜은 GB당 월 $0.35) · 그중 확인 이미지 {data ? mb(data.db.images.bytes) : "–"}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <DbRow icon={<Trophy size={14} />} label="리더보드 기록" value={data?.records.total} sub={data ? `최근 7일 ${data.records.week} · 사용자 ${data.records.users}` : undefined} />
              <DbRow icon={<Target size={14} />} label="레퍼런스 정답표" value={data?.references.total} sub={data ? `보정에 사용 ${data.references.active}` : undefined} />
              <DbRow icon={<Film size={14} />} label="자동 분석 영상" value={data?.refauto.videos} sub={data ? `킥 ${totalKicks} · 수동 분석 ${data.refauto.manualRefs}` : undefined} />
              <DbRow icon={<Video size={14} />} label="확인 이미지" value={data?.db.images.count} sub={data ? mb(data.db.images.bytes) : undefined} />
            </div>
          </div>
        </section>

        {/* 자동화 */}
        <section className="flex flex-col gap-3">
          <SectionTitle>자동화 자세히</SectionTitle>

          <div className="glass-card p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <IconBox color="var(--color-neon-pink)">
                  <Video size={18} />
                </IconBox>
                <div>
                  <div className="font-semibold">레퍼런스 영상 자동 분석</div>
                  <p className="text-xs text-gray-400">Mac 이 5분마다 USB 영상 폴더를 분석 → 결과가 있을 때·30분마다 여기에 올림</p>
                </div>
              </div>
              <StatusPill state={data ? workerState : "unknown"} />
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat label="마지막 동기화" value={data ? ago(worker?.at, data.generatedAt) : "–"} />
              <Stat label="영상" value={data ? `${ra?.videos ?? 0}개` : "–"} />
              <Stat label="킥" value={data ? `${totalKicks}개` : "–"} />
            </div>

            {totalKicks > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/5">
                  {VERDICTS.filter((v) => kicks[v.key]).map((v) => (
                    <div key={v.key} style={{ width: `${(100 * kicks[v.key]) / totalKicks}%`, background: v.color }} title={`${v.label} ${kicks[v.key]}`} />
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {VERDICTS.filter((v) => kicks[v.key]).map((v) => (
                    <Link
                      key={v.key}
                      href={`/admin/refauto?tab=${v.tab}`}
                      className="flex items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1.5 text-xs text-gray-200 hover:bg-white/5"
                    >
                      <span className="h-2 w-2 rounded-full" style={{ background: v.color }} />
                      {v.label} <span className="font-mono text-gray-400">{kicks[v.key]}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {worker && (
              <p className="text-[11px] text-gray-500 flex flex-wrap items-center gap-x-2">
                <Cpu size={12} /> {worker.host ?? "Mac"} · 1회 {worker.seconds ?? "?"}초 · OpenCV {worker.cv ?? "?"}
                {worker.cv && worker.cv_expected && worker.cv !== worker.cv_expected && <span className="text-yellow-300">(검증 판 {worker.cv_expected} 아님)</span>}
              </p>
            )}

            <Link
              href="/admin/refauto"
              className="flex items-center justify-center gap-1.5 rounded-xl bg-white text-black py-2.5 text-sm font-semibold hover:bg-gray-200"
            >
              분석 결과 열기 <ArrowUpRight size={16} />
            </Link>
          </div>

          {data?.collector && <CollectorCard c={data.collector} now={data.generatedAt} />}
        </section>

        {/* 측정 정확도 */}
        <section className="flex flex-col gap-3">
          <SectionTitle>측정 정확도 (정답과 비교)</SectionTitle>
          <AccuracyCard a={data?.accuracy} />
        </section>

        {/* 사용자 화면 (접어 둠) */}
        <details className="group/d">
          <summary className="cursor-pointer list-none px-1 py-1 [&::-webkit-details-marker]:hidden font-mono text-[11px] uppercase tracking-[0.2em] text-gray-500 hover:text-gray-300 group-open/d:mb-3">
            사용자 화면 바로가기 <span className="group-open/d:hidden">▸</span><span className="hidden group-open/d:inline">▾</span>
          </summary>
          <div className="glass-card divide-y divide-white/5 overflow-hidden">
            <NavRow href="/" icon={<Smartphone size={18} />} color="#ffffff" title="홈" desc="/" />
            <NavRow href="/start" icon={<Target size={18} />} color="#ffffff" title="측정 고르기" desc="/start · 어디서 찍었나요? (홈의 '측정 시작')" />
            <NavRow href="/analyze" icon={<Target size={18} />} color="#ffffff" title="구속 측정" desc="/analyze · 옆에서 찍은 영상" />
            <NavRow href="/analyze/freekick" icon={<Video size={18} />} color="#ffffff" title="프리킥 측정" desc="/analyze/freekick · 대각선 뒤" badge="베타" muted />
            <NavRow href="/phone-check" icon={<Smartphone size={18} />} color="#ffffff" title="내 폰 확인" desc="/phone-check · A4 종이로 화각 재기, 샘플 킥으로 계산 확인" />
            <NavRow href="/leaderboard" icon={<Trophy size={18} />} color="#ffffff" title="구속 순위" desc="/leaderboard" />
          </div>
        </details>

        {/* 아직 없는 기능 (접어 둠) */}
        <details className="group/m pb-6">
          <summary className="cursor-pointer list-none px-1 py-1 [&::-webkit-details-marker]:hidden font-mono text-[11px] uppercase tracking-[0.2em] text-gray-500 hover:text-gray-300 group-open/m:mb-3">
            아직 없는 기능 {MISSING.length}개 <span className="group-open/m:hidden">▸</span><span className="hidden group-open/m:inline">▾</span>
          </summary>
          <ul className="glass-card divide-y divide-white/5 overflow-hidden text-sm">
            {MISSING.map(([title, desc]) => (
              <li key={title} className="flex gap-3 p-4">
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full border border-gray-500" />
                <div>
                  <div className="font-medium text-gray-200">{title}</div>
                  <div className="text-xs text-gray-500">{desc}</div>
                </div>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}

const MISSING: [string, string][] = [
  ["옆 구도 영상 자동 수집·측정", "유튜브 수집은 대각선 뒤 분석(refauto)으로만 들어갑니다 — 옆에서 찍은 영상(구속 측정 방식)은 따로 연결 필요"],
  ["레이더 숫자 자동 판독", "정답 숫자는 사람이 영상을 보고 입력 (레이더 화면은 자동 판독이 잘 안 됨)"],
  ["레퍼런스로 앱 보정", "정답표는 아직 '보정에 사용 안 함' — 같은 영상의 앱 측정값과 짝지어 보정 계수를 내는 단계가 없음"],
  ["프리킥 측정 결과 저장", "/analyze/freekick 결과는 저장·리더보드에 올라가지 않음"],
  ["알림", "확인할 킥이 생기거나 Mac 이 오래 꺼져 있으면 휴대폰으로 알리기"],
  ["관리자 로그인", "지금은 기기마다 토큰을 한 번 입력하는 방식"],
];

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="px-1 font-mono text-[11px] uppercase tracking-[0.2em] text-gray-500">{children}</h2>;
}

function IconBox({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5" style={{ color }}>
      {children}
    </div>
  );
}

function StatusPill({ state }: { state: "on" | "idle" | "off" | "unknown" }) {
  const m = {
    on: ["실행 중", "bg-[var(--color-neon-green)]", "text-[var(--color-neon-green)] border-[var(--color-neon-green)]/30"],
    idle: ["대기", "bg-[#ffc53d]", "text-[#ffc53d] border-[#ffc53d]/30"],
    off: ["꺼짐", "bg-gray-500", "text-gray-400 border-white/15"],
    unknown: ["–", "bg-gray-600", "text-gray-500 border-white/10"],
  }[state];
  return (
    <span className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${m[2]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${m[1]} ${state === "on" ? "animate-pulse" : ""}`} />
      {m[0]}
    </span>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/5 px-2 py-2.5">
      <div className="text-sm font-semibold">{value}</div>
      <div className="text-[11px] text-gray-500">{label}</div>
    </div>
  );
}

function DbRow({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value?: number; sub?: string }) {
  return (
    <div className="rounded-xl bg-white/5 p-3">
      <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
        {icon} {label}
      </div>
      <div className="mt-1 font-mono text-xl font-bold">{value ?? "–"}</div>
      {sub && <div className="text-[11px] text-gray-500">{sub}</div>}
    </div>
  );
}

function NavRow({
  href,
  icon,
  color,
  title,
  desc,
  badge,
  muted,
}: {
  href: string;
  icon: React.ReactNode;
  color: string;
  title: string;
  desc: string;
  badge?: string;
  muted?: boolean;
}) {
  return (
    <Link href={href} className="group flex items-center gap-3 p-4 hover:bg-white/5 transition-colors">
      <IconBox color={color}>{icon}</IconBox>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-medium">{title}</span>
          {badge && (
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                muted ? "border border-white/15 text-gray-400" : "bg-[#ffc53d]/15 text-[#ffc53d]"
              }`}
            >
              {badge}
            </span>
          )}
        </div>
        <div className="truncate text-xs text-gray-500">{desc}</div>
      </div>
      <ChevronRight size={18} className="shrink-0 text-gray-500 group-hover:translate-x-0.5 group-hover:text-gray-300 transition" />
    </Link>
  );
}

function CollectorCard({ c, now }: { c: Collector | null; now?: string }) {
  const age = c?.at && now ? (new Date(now).getTime() - new Date(c.at).getTime()) / 1000 : Infinity;
  const state = !c ? "unknown" : age < 7 * 3600 ? "on" : age < 26 * 3600 ? "idle" : "off";
  const t = c?.totals ?? {};
  const last = c?.last ?? {};
  return (
    <div className="glass-card p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <IconBox color="var(--color-neon-blue)">
            <Search size={18} />
          </IconBox>
          <div>
            <div className="font-semibold">유튜브 레퍼런스 수집</div>
            <p className="text-xs text-gray-400">6시간마다 검색 → AI 선별(레이더·페널티킥) → 받기 → USB 폴더 → 자동 분석</p>
          </div>
        </div>
        <StatusPill state={state} />
      </div>
      {!c ? (
        <p className="text-xs text-gray-400">
          아직 한 번도 실행되지 않았습니다. Mac 에서 <code className="font-mono text-gray-300">bash scripts/refauto/install_launchd.sh /Volumes/KICKDOSA/freekick</code> 를 실행하면 시작됩니다.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-2 text-center">
            <Stat label="마지막 실행" value={now ? ago(c.at, now) : "–"} />
            <Stat label="살펴본 영상" value={`${t.seen ?? 0}`} />
            <Stat label="받음" value={`${t.downloaded ?? 0}`} />
            <Stat label="받을 차례" value={`${c.queue ?? 0}`} />
          </div>
          <p className="text-[11px] text-gray-500">
            지난 실행: 새 영상 {last.new ?? 0} · 받기 {last.keep ?? 0} · 애매 {last.review ?? 0} · 제외 {last.reject ?? 0} · 받음 {last.downloaded ?? 0}
            {last.waiting ? ` · USB 기다림 ${last.waiting}` : ""}
          </p>
          {(last.errors ?? []).length > 0 && (
            <p className="rounded-lg border border-yellow-300/30 bg-yellow-300/10 px-3 py-2 text-xs text-yellow-100">{last.errors!.join(" · ")}</p>
          )}
          {(c.downloaded ?? []).length > 0 && (
            <ul className="flex flex-col gap-1 text-xs">
              {c.downloaded!.slice(0, 5).map((v) => (
                <li key={v.id}>
                  <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" className="flex items-start gap-1.5 text-gray-300 hover:text-white">
                    <ExternalLink size={12} className="mt-0.5 shrink-0 text-gray-500" />
                    <span className="min-w-0 flex-1 truncate">{v.title ?? v.id}</span>
                    <span className="shrink-0 text-gray-500">{v.reason === "penalty" ? "페널티킥" : "레이더"}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/admin/refauto?tab=youtube"
            className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 py-2.5 text-sm font-semibold hover:bg-white/5"
          >
            받은 영상 분석 결과 · 정답 입력 <ArrowUpRight size={16} />
          </Link>
        </>
      )}
    </div>
  );
}

function AccuracyCard({ a }: { a?: Accuracy }) {
  const r = a?.radar.all;
  const sure = a?.radar.sure;
  const p = a?.penalty;
  return (
    <div className="glass-card p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <IconBox color="#ffc53d">
          <Gauge size={18} />
        </IconBox>
        <div>
          <div className="font-semibold">정답이 있는 킥으로 오차 확인</div>
          <p className="text-xs text-gray-400">
            레이더 숫자는 킥 하나당 ±6% 흔들려서, 하나보다 <b className="text-gray-300">여럿의 평균</b>을 봅니다. 구도별 {TARGET_N}개가 목표입니다.
          </p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <ErrBox title="레이더 정답 (전체)" s={r} note="측정 ÷ 정답 − 1" />
        <ErrBox title="레이더 정답 (확정·수동 확정만)" s={sure} note="자동 판정이 믿을 만한 킥" />
        <ErrBox title="페널티킥 거리" s={p} note="계산한 킥 거리 ÷ 11 m − 1 · 거리 축척이 틀린 만큼 속도도 틀림" />
        <div className="rounded-xl bg-white/5 p-3 text-xs text-gray-400 flex flex-col justify-center gap-1">
          <span>스마트볼·앱 등 통계 제외 정답 {a?.otherTruth ?? 0}개</span>
          <Link href="/admin/refauto?tab=truth" className="text-sky-300 hover:underline">
            정답 있는 킥 모두 보기 →
          </Link>
        </div>
      </div>
      {r && r.items.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs font-mono text-gray-300">
          {r.items.slice(0, 5).map((i) => (
            <li key={`${i.file}#${i.kick}`} className="flex justify-between gap-2">
              <span className="truncate font-sans">
                {i.file} · 킥{i.kick}
              </span>
              <span className="shrink-0">
                {i.measured.toFixed(1)} / {i.truth.toFixed(1)} <span className={Math.abs(i.err) <= 0.07 ? "text-[var(--color-neon-green)]" : "text-orange-300"}>{pct(i.err)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ErrBox({ title, s, note }: { title: string; s?: ErrSummary; note: string }) {
  const n = s?.n ?? 0;
  return (
    <div className="rounded-xl bg-white/5 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-gray-400">{title}</span>
        <span className="font-mono text-[11px] text-gray-500">
          {n}/{TARGET_N}
        </span>
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="font-mono text-xl font-bold">{n ? pct(s!.bias) : "–"}</span>
        <span className="text-[11px] text-gray-400">평균 치우침</span>
      </div>
      <div className="text-[11px] text-gray-500">
        {n ? `오차 중앙값 ${pct(s!.medianAbs).replace("+", "±")} · 최대 ${pct(s!.maxAbs).replace("+", "±")}` : "아직 없음"} · {note}
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/5">
        <div className="h-full rounded-full bg-[#ffc53d]" style={{ width: `${Math.min(100, (100 * n) / TARGET_N)}%` }} />
      </div>
    </div>
  );
}

type NeonCost = {
  configured: boolean;
  error?: string;
  periodStart?: string;
  periodEnd?: string;
  cuHours?: number;
  storageGb?: number;
  transferGb?: number;
  costSoFar?: number;
  costMonth?: number;
  cuHoursMonth?: number;
};

const USD_KRW = 1450; // 대략 환율 (참고용)
function usd(x?: number) {
  if (x === undefined) return "–";
  return `$${x < 10 ? x.toFixed(2) : x.toFixed(1)}`;
}
function krw(x?: number) {
  return x === undefined ? "" : `약 ${(Math.round((x * USD_KRW) / 100) * 100).toLocaleString("ko-KR")}원`;
}

/** Neon API 로 이번 사용 기간의 계산 시간·용량·전송량 → 예상 비용. DB 에는 접속하지 않는다 (서버에서 10분 캐시). */
function CostCard({ token, ready }: { token: string; ready: boolean }) {
  const [c, setC] = useState<NeonCost | null>(null);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    void fetch("/api/admin/cost", { headers: token ? { "x-admin-token": token } : {}, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && setC(j))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [token, ready]);

  const day = (iso?: string) => (iso ? `${new Date(iso).getMonth() + 1}/${new Date(iso).getDate()}` : "");
  return (
    <div className="glass-card p-4 sm:p-5 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <IconBox color="#ffc53d">
          <Gauge size={18} />
        </IconBox>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Neon 데이터베이스 · Launch 플랜</div>
          <p className="text-xs text-gray-400">
            쓴 만큼 냄: 계산 시간 CU-시간당 $0.106 · 저장 GB당 월 $0.35 · 전송 500GB까지 무료. 요청이 5분 없으면 DB 가 잠들어 비용이 멈춥니다.
          </p>
        </div>
      </div>
      {!c ? (
        <p className="text-xs text-gray-500">불러오는 중…</p>
      ) : !c.configured ? (
        <p className="rounded-lg border border-yellow-300/30 bg-yellow-300/10 px-3 py-2 text-xs text-yellow-100">
          비용을 보려면 Neon API 키가 필요합니다: Neon 콘솔 → 설정 → API keys 에서 만들고, Vercel 프로젝트 환경변수{" "}
          <code className="font-mono">NEON_API_KEY</code> 로 넣은 뒤 다시 배포.
        </p>
      ) : c.error ? (
        <p className="rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2 text-xs text-red-200">사용량을 불러오지 못했습니다 ({c.error}).</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-white/5 p-3">
              <div className="text-[11px] text-gray-400">지금까지 ({day(c.periodStart)}~)</div>
              <div className="mt-1 font-mono text-xl font-bold">{usd(c.costSoFar)}</div>
              <div className="text-[11px] text-gray-500">{krw(c.costSoFar)}</div>
            </div>
            <div className="rounded-xl bg-white/5 p-3">
              <div className="text-[11px] text-gray-400">이대로면 한 달 ({day(c.periodEnd)}까지)</div>
              <div className="mt-1 font-mono text-xl font-bold">{usd(c.costMonth)}</div>
              <div className="text-[11px] text-gray-500">{krw(c.costMonth)}</div>
            </div>
          </div>
          <p className="text-[11px] text-gray-500">
            계산 {c.cuHours?.toFixed(1)} CU-시간 (한 달 예상 {c.cuHoursMonth?.toFixed(0)}, 무료 한도는 100) · 저장 {c.storageGb?.toFixed(2)} GB · 전송{" "}
            {c.transferGb?.toFixed(1)} GB · Neon 의 현재 사용량으로 계산한 예상치라 청구서와 조금 다를 수 있음
          </p>
        </>
      )}
    </div>
  );
}
