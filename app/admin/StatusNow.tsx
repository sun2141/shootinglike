"use client";

import Link from "next/link";
import { ChevronRight, CircleCheck, Copy, TriangleAlert } from "lucide-react";
import { useState } from "react";

/**
 * 관리자 대시보드 맨 위 '지금 상태' — 레퍼런스 작업이 어디까지 왔고, 멈췄다면 왜인지, 사람이 할 일이 뭔지.
 * 흐름: ① 유튜브 수집(Mac, 6시간마다) → ② 영상 분석(Mac, 5분마다, USB 영상 폴더 필요) → ③ 사람 확인 → ④ 정답 모으기(정확도).
 * Mac 은 자기가 언제 돌았는지만 올리므로, 꺼짐/USB 빠짐은 두 작업의 마지막 시각을 비교해 추정한다
 * (heartbeat 가 있으면 그것을 믿는다 — scripts/refauto/cloud.py).
 */

export type Heartbeat = { at?: string; host?: string; usb?: boolean; paused?: boolean; folder?: string };
type Worker = { at?: string; cv?: string; cv_expected?: string | null };
type Collector = {
  at?: string;
  last?: { new?: number; downloaded?: number; waiting?: number; errors?: string[] };
  totals?: { downloaded?: number };
  queue?: number;
};

export type StatusInput = {
  generatedAt: string;
  worker: Worker | null;
  heartbeat: Heartbeat | null;
  collector: Collector | null;
  review: number;
  notMeasurable: number;
  editsPending: number;
  truthN: number;
  truthTarget: number;
};

type Tone = "ok" | "wait" | "warn" | "off";
type Need = { key: string; title: string; detail?: string; href?: string; code?: string };
type Step = { n: number; title: string; tone: Tone; status: string; next?: string; href?: string };

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const COLLECT_EVERY = 6 * HOUR;
const ANALYZE_EVERY = 30 * MIN; // Mac 은 5분마다 USB 를 보지만 서버에는 결과가 있을 때·30분마다만 연락 (DB 비용)
const INSTALL_CMD = "REFCOLLECT=0 bash scripts/refauto/install_launchd.sh /Volumes/KICKDOSA/freekick";

function ago(ms: number) {
  if (!Number.isFinite(ms)) return "기록 없음";
  const s = ms / 1000;
  if (s < 90) return "방금";
  if (s < 3600) return `${Math.round(s / 60)}분 전`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)}시간 전`;
  return `${Math.round(s / 86400)}일 전`;
}

/** 이 기기 시간대로 '오후 3:20' · 다른 날이면 '내일 오전 3:20' / '12월 15일 오전 3:20' */
function clock(at: number, now: number) {
  const d = new Date(at);
  const t = d.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(new Date(now))) / 86400000);
  if (diff === 0) return t;
  if (diff === 1) return `내일 ${t}`;
  if (diff === -1) return `어제 ${t}`;
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${t}`;
}

const t = (iso?: string | null) => (iso ? new Date(iso).getTime() : NaN);

export function buildStatus(s: StatusInput) {
  const now = t(s.generatedAt);
  const wAt = t(s.worker?.at);
  const hAt = t(s.heartbeat?.at);
  const cAt = t(s.collector?.at);
  const wAge = now - wAt; // NaN → 비교가 모두 false
  const cAge = now - cAt;
  const hAge = now - hAt;
  const hbFresh = hAge < 45 * MIN;
  // 결과 올리기(worker)는 한 번 돌 때 끝에 오고, heartbeat 는 시작할 때도 온다 — 긴 분석(최대 약 1시간) 중에도 '돌아가는 중'
  const analyzing = wAge < 45 * MIN || (s.heartbeat?.usb === true && !s.heartbeat?.paused && hAge < 90 * MIN);
  const collectorAlive = cAge < COLLECT_EVERY + HOUR;
  const usbOut = (hbFresh && s.heartbeat?.usb === false) || (!analyzing && !hbFresh && collectorAlive);
  const paused = hbFresh && s.heartbeat?.paused === true;
  const macOff = !analyzing && !hbFresh && !collectorAlive;
  const lastBeat = Math.min(...[wAge, hAge, cAge].filter(Number.isFinite), Infinity);

  const needs: Need[] = [];
  const steps: Step[] = [];

  // ① 유튜브 수집
  const c = s.collector;
  if (!c) {
    steps.push({ n: 1, title: "유튜브 수집", tone: "off", status: "아직 한 번도 실행되지 않음" });
    needs.push({ key: "install", title: "Mac 에 자동 실행을 설치해 주세요", detail: "Mac 터미널에서 ~/shooting-like 폴더에서 한 번 실행", code: INSTALL_CMD });
  } else if (collectorAlive) {
    const last = c.last ?? {};
    const nextAt = cAt + COLLECT_EVERY;
    steps.push({
      n: 1,
      title: "유튜브 수집",
      tone: (last.errors ?? []).length ? "warn" : "ok",
      status: `${ago(cAge)} 실행 · 새 영상 ${last.new ?? 0} · 받음 ${last.downloaded ?? 0}${c.queue ? ` · 받을 차례 ${c.queue}` : ""}`,
      next: `다음 실행 ${nextAt > now ? `약 ${clock(nextAt, now)}` : "곧"} (6시간마다)`,
    });
    if ((last.errors ?? []).length) needs.push({ key: "cerr", title: "유튜브 수집 중 오류", detail: last.errors!.join(" · ") });
    if (last.waiting) needs.push({ key: "wait", title: `USB 를 꽂아 주세요 — 받은 영상 ${last.waiting}개가 Mac 에서 기다립니다`, detail: "USB 영상 폴더가 보이면 다음 수집 때 자동으로 옮깁니다." });
  } else {
    steps.push({ n: 1, title: "유튜브 수집", tone: "off", status: `멈춤 · 마지막 실행 ${ago(cAge)}`, next: "Mac 이 켜지면 바로 다시 시작" });
  }

  // ② 영상 분석
  if (paused) {
    steps.push({ n: 2, title: "영상 분석", tone: "wait", status: "일시정지 (USB 안전 분리 중)", next: "USB 를 다시 꽂으면 바로 이어서" });
  } else if (usbOut) {
    steps.push({ n: 2, title: "영상 분석", tone: "warn", status: `USB 영상 폴더가 안 보여 멈춤 · 마지막 분석 ${ago(wAge)}`, next: "USB 를 꽂으면 바로 이어서" });
    if (!needs.some((n) => n.key === "wait")) needs.push({ key: "usb", title: "SD카드(KICKDOSA)를 Mac 에 꽂아 주세요", detail: "영상 분석은 SD카드의 영상 폴더(/Volumes/KICKDOSA/freekick)가 있어야 돕니다. Mac 은 켜져 있습니다." });
  } else if (analyzing) {
    const nextAt = Math.max(wAt || 0, hAt || 0) + ANALYZE_EVERY;
    steps.push({
      n: 2,
      title: "영상 분석",
      tone: "ok",
      status: `돌아가는 중 · 마지막 신호 ${ago(Math.min(...[wAge, hAge].filter(Number.isFinite)))}`,
      next: `다음 확인 ${nextAt > now ? `약 ${clock(nextAt, now)}` : "곧"} (서버 연락 30분마다 · 새 영상 결과는 바로)`,
    });
  } else {
    steps.push({ n: 2, title: "영상 분석", tone: "off", status: Number.isFinite(wAge) ? `멈춤 · 마지막 분석 ${ago(wAge)}` : "아직 한 번도 실행되지 않음", next: "Mac 이 켜지고 USB 가 꽂히면 시작" });
  }
  if (macOff && c) {
    needs.unshift({
      key: "mac",
      title: "Mac 을 켜 두세요",
      detail: `수집·분석 모두 Mac 에서 돕니다. 마지막 신호 ${ago(lastBeat)}. 덮개를 닫거나 잠자기면 멈춥니다 (전원 연결 + 잠자기 끔 권장).`,
    });
  }
  if (s.worker?.cv && s.worker.cv_expected && s.worker.cv !== s.worker.cv_expected) {
    needs.push({ key: "cv", title: "Mac 분석 도구 판이 다릅니다", detail: `OpenCV ${s.worker.cv} (검증한 판 ${s.worker.cv_expected}). 아래 명령을 다시 실행하면 맞춰집니다.`, code: INSTALL_CMD });
  }

  // ③ 사람 확인
  steps.push({
    n: 3,
    title: "사람 확인",
    tone: s.review ? "warn" : "ok",
    status: s.review ? `확인할 킥 ${s.review}건` : "확인할 킥 없음",
    next: s.editsPending ? `고친 것 ${s.editsPending}건 Mac 반영 대기 (30분 안에)` : s.notMeasurable ? `측정 불가 ${s.notMeasurable}건은 손으로 고치면 살릴 수 있음` : undefined,
    href: s.review ? "/admin/refauto?tab=review" : "/admin/refauto",
  });
  if (s.review) needs.push({ key: "review", title: `확인할 킥 ${s.review}건`, detail: "킥마다 확정 · 제외, 틀렸으면 골대·공을 눌러 고칩니다.", href: "/admin/refauto?tab=review" });

  // ④ 정답 모으기
  steps.push({
    n: 4,
    title: "정답 모으기 (정확도)",
    tone: s.truthN >= s.truthTarget ? "ok" : "wait",
    status: `레이더 정답이 있는 확정 킥 ${s.truthN} / ${s.truthTarget}개`,
    next: s.truthN >= s.truthTarget ? "목표 도달 — 평균 치우침을 믿을 수 있음" : "받은 유튜브 영상에 레이더 숫자를 넣으면 늘어남",
    href: "/admin/refauto?tab=youtube",
  });

  return { needs, steps };
}

const TONE: Record<Tone, { dot: string; text: string }> = {
  ok: { dot: "bg-[var(--color-neon-green)]", text: "text-[var(--color-neon-green)]" },
  wait: { dot: "bg-sky-400", text: "text-sky-300" },
  warn: { dot: "bg-[#ffc53d]", text: "text-[#ffc53d]" },
  off: { dot: "bg-gray-500", text: "text-gray-400" },
};

export default function StatusNow({ input }: { input: StatusInput | null }) {
  if (!input) {
    return <div className="glass-card h-40 animate-pulse" aria-label="현황 불러오는 중" />;
  }
  const { needs, steps } = buildStatus(input);
  const ok = needs.length === 0;

  return (
    <section className="glass-card overflow-hidden">
      {/* 한 줄 결론 */}
      <div className={`flex items-center gap-3 p-4 ${ok ? "bg-[var(--color-neon-green)]/10" : "bg-[#ffc53d]/10"}`}>
        <div
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
            ok ? "bg-[var(--color-neon-green)]/20 text-[var(--color-neon-green)]" : "bg-[#ffc53d]/20 text-[#ffc53d]"
          }`}
        >
          {ok ? <CircleCheck size={22} /> : <TriangleAlert size={22} />}
        </div>
        <div className="min-w-0">
          <div className="text-lg font-bold leading-tight">{ok ? "자동으로 잘 돌아가고 있어요" : `해 주실 일 ${needs.length}가지`}</div>
          <div className="text-xs text-gray-300">
            {ok ? "지금은 할 일이 없습니다. 새 영상이 분석되면 여기에 '확인할 킥'이 생깁니다." : "아래 순서대로 하면 작업이 이어집니다."}
          </div>
        </div>
      </div>

      {/* 필요한 것 */}
      {!ok && (
        <ol className="divide-y divide-white/5 border-b border-white/5">
          {needs.map((n, i) => (
            <NeedRow key={n.key} i={i + 1} need={n} />
          ))}
        </ol>
      )}

      {/* 단계별 진행 */}
      <div className="p-4">
        <div className="mb-3 font-mono text-[11px] uppercase tracking-[0.2em] text-gray-500">작업 흐름</div>
        <ol className="relative flex flex-col gap-4">
          <span className="absolute left-[11px] top-2 bottom-2 w-px bg-white/10" aria-hidden />
          {steps.map((s) => {
            const body = (
              <>
                <span className={`relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#111] ring-1 ring-white/15`}>
                  <span className={`h-2.5 w-2.5 rounded-full ${TONE[s.tone].dot} ${s.tone === "ok" && s.n === 2 ? "animate-pulse" : ""}`} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-semibold">
                      {s.n}. {s.title}
                    </span>
                  </div>
                  <div className={`text-[13px] ${TONE[s.tone].text}`}>{s.status}</div>
                  {s.next && <div className="text-[11px] text-gray-500">{s.next}</div>}
                </div>
                {s.href && <ChevronRight size={16} className="mt-1 shrink-0 text-gray-500" />}
              </>
            );
            return (
              <li key={s.n}>
                {s.href ? (
                  <Link href={s.href} className="flex gap-3 rounded-lg hover:bg-white/5">
                    {body}
                  </Link>
                ) : (
                  <div className="flex gap-3">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

function NeedRow({ i, need }: { i: number; need: Need }) {
  const [copied, setCopied] = useState(false);
  const inner = (
    <>
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#ffc53d] text-xs font-bold text-black">{i}</span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">{need.title}</div>
        {need.detail && <div className="mt-0.5 text-xs text-gray-400 break-keep">{need.detail}</div>}
        {need.code && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              void navigator.clipboard?.writeText(need.code!).then(() => setCopied(true));
            }}
            className="mt-2 flex w-full items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-2.5 py-2 text-left"
          >
            <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-gray-200">{need.code}</code>
            <span className="flex shrink-0 items-center gap-1 text-[11px] text-gray-400">
              <Copy size={12} /> {copied ? "복사됨" : "복사"}
            </span>
          </button>
        )}
      </div>
      {need.href && <ChevronRight size={18} className="mt-0.5 shrink-0 text-gray-400" />}
    </>
  );
  return (
    <li>
      {need.href ? (
        <Link href={need.href} className="flex gap-3 p-4 hover:bg-white/5">
          {inner}
        </Link>
      ) : (
        <div className="flex gap-3 p-4">{inner}</div>
      )}
    </li>
  );
}
