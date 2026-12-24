"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2, Plus } from "lucide-react";
import { LabError, LabHead, LabPage, LEVEL_TEXT, pct, useLabApi } from "@/components/admin/lab";
import { condNames, runTitle, type Run, type RunStatus } from "@/lib/virtual-lab";
import { AUTO_OFF, evidence, findings, kicksText, nextAuto, openRuns, planText, type Auto } from "@/lib/virtual-lab/auto";

/** 가상 영상 실험실 첫 화면: 자동 진행 · 앱에서 고칠 것 · 실험 기록. 영상 만들기·측정은 Mac (scripts/virtual-lab) */

const STATUS: Record<RunStatus, [string, string]> = {
  pending: ["Mac 대기 중", "text-sky-300"],
  working: ["Mac이 재는 중", "text-[#ffc53d]"],
  done: ["완료", "text-[#39FF14]"],
  failed: ["실패", "text-red-300"],
};

function AutoCard({ runs, auto, busy, onToggle }: { runs: Run[]; auto: Auto; busy: boolean; onToggle: () => void }) {
  const st = nextAuto(runs, auto.code ?? null, auto.since, auto.version);
  const now = openRuns(runs).at(-1);
  const phase = now?.config.steps ? "약한 조건을 다른 킥으로 더 재는 중" : now?.status === "pending" ? "Mac이 가져가기를 기다리는 중" : "Mac이 재는 중";
  let line: string;
  let sub: string | null = null;
  if (now) {
    line = phase;
    sub = `${planText(now.config)} (${kicksText(now.config)})`;
  } else if (!auto.on) line = "켜 두면 조건을 알아서 골라 끝까지 이어서 재요.";
  else if (st.stopped) {
    line = "Mac에서 문제가 생겨 멈췄어요. Mac에서 새 코드를 받으면 다시 시작하고, 껐다 켜도 다시 해 봐요.";
    sub = st.stopped;
  } else if (auto.code && !st.next) line = "지금 측정 코드로 잴 것은 다 쟀어요. 코드가 바뀌면 같은 영상으로 다시 재요.";
  else line = "Mac이 켜져 있고 SD카드가 꽂혀 있으면 30분 안에 시작해요.";
  return (
    <section className={`glass-card flex flex-col gap-3 p-4 ${auto.on ? "border-[#39FF14]/40" : ""}`}>
      <button type="button" role="switch" aria-checked={auto.on} disabled={busy} onClick={onToggle} className="flex min-h-12 items-center justify-between gap-3 text-left disabled:opacity-60">
        <span className="text-[17px] font-bold">자동 진행</span>
        <span className={`flex h-9 w-16 shrink-0 items-center rounded-full p-1 transition-colors ${auto.on ? "justify-end bg-[#39FF14]" : "justify-start bg-zinc-600"}`}>
          <span className={`h-7 w-7 rounded-full ${auto.on ? "bg-black" : "bg-white"}`} />
        </span>
      </button>
      <div>
        <p className="text-sm">{line}</p>
        {sub && <p className="mt-0.5 text-[13px] text-gray-400">{sub}</p>}
      </div>
      {auto.on && auto.code && (
        <div>
          <div className="flex gap-1.5" aria-hidden>
            {Array.from({ length: st.total }, (_, i) => (
              <span key={i} className={`h-2 flex-1 rounded-full ${i < st.done ? "bg-[#39FF14]" : "bg-white/15"}`} />
            ))}
          </div>
          <p className="mt-1.5 text-[13px] text-gray-400">
            모든 조건 훑기 {st.done}/{st.total}
            {st.done === st.total && (st.next ? ", 약한 조건 확인 중" : ", 확인까지 끝")}
          </p>
        </div>
      )}
    </section>
  );
}

export default function LabHome() {
  const { ready, call } = useLabApi();
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [auto, setAuto] = useState<Auto>(AUTO_OFF);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    call("/api/admin/lab")
      .then((j) => {
        if (!alive) return;
        setRuns(j.runs);
        setAuto(j.auto ?? AUTO_OFF);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [ready, call]);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      setAuto((await call("/api/admin/lab", { op: "auto", on: !auto.on })).auto);
    } catch (e) {
      setError(e instanceof Error ? e.message : "바꾸지 못했습니다.");
    }
    setBusy(false);
  };

  const f = runs ? findings(runs, auto.code) : null;
  const fix = f?.list.filter((x) => x.status !== "fixed") ?? [];
  const fixed = f ? f.list.length - fix.length : 0;
  return (
    <LabPage>
      <LabHead href="/admin" back="대시보드" title="가상 영상 실험실" desc="정답을 아는 영상으로 앱의 측정이 어디서 틀리는지 찾아요." />
      {error && <LabError>{error}</LabError>}
      {!runs && !error && <Loader2 className="mx-auto my-8 animate-spin text-gray-400" aria-label="불러오는 중" />}
      {runs && <AutoCard runs={runs} auto={auto} busy={busy} onToggle={() => void toggle()} />}

      {f && f.total > 0 && (
        <section className="glass-card overflow-hidden">
          <div className="flex items-baseline justify-between gap-2 px-4 pb-2 pt-4">
            <h2 className="font-semibold">앱에서 고칠 것</h2>
            <span className="text-[13px] text-gray-400">
              조건 {f.total}개 중 {f.good}개는 정확해요
            </span>
          </div>
          {fix.slice(0, 3).map((x) => (
            <Link key={x.key} href={`/admin/lab/fixes#${x.key}`} className="flex items-center gap-3 border-t border-white/10 px-4 py-3 hover:bg-white/5">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{x.title}</span>
                <span className="block text-[13px] text-gray-400">{evidence(x)}</span>
              </span>
              <span className={`font-mono text-[17px] font-bold ${LEVEL_TEXT[x.level]}`}>{pct(x.now.med)}</span>
            </Link>
          ))}
          <Link href="/admin/lab/fixes" className="flex min-h-12 items-center justify-between border-t border-white/10 px-4 text-sm font-semibold hover:bg-white/5">
            {fix.length ? `고칠 것 ${fix.length}개` : "기준을 벗어난 조건이 없어요"}
            {fixed > 0 && `, 고쳐진 것 ${fixed}개`}
            <ChevronRight size={16} className="text-gray-400" />
          </Link>
        </section>
      )}

      <Link href="/admin/lab/new" className="flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border-[1.5px] border-zinc-500 text-[15px] font-semibold hover:bg-white/5">
        <Plus size={18} /> 조건을 직접 골라 실험하기
      </Link>

      {runs && (
        <section className="flex flex-col gap-2.5">
          <h2 className="font-semibold">실험 기록</h2>
          {!runs.length ? (
            <p className="glass-card p-4 text-sm text-gray-400">아직 실험이 없어요. 자동 진행을 켜면 첫 실험부터 알아서 시작해요.</p>
          ) : (
            <div className="glass-card divide-y divide-white/10 overflow-hidden">
              {runs.map((r) => (
                <Link key={r.id} href={`/admin/lab/${r.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-white/5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">
                      {runTitle(r)}
                      {r.auto && <span className="ml-1.5 text-[13px] font-normal text-gray-400">자동</span>}
                    </span>
                    <span className="block text-[13px] text-gray-400">{r.config.steps ? planText(r.config) : condNames(r.config)}</span>
                  </span>
                  <span className={`shrink-0 text-[13px] font-semibold ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span>
                  <ChevronRight size={16} className="shrink-0 text-gray-400" />
                </Link>
              ))}
            </div>
          )}
        </section>
      )}
    </LabPage>
  );
}
