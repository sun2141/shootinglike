"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2, Plus } from "lucide-react";
import { LabError, LabHead, LabPage, LEVEL_TEXT, Stats, pct, useLabApi } from "@/components/admin/lab";
import { condNames, levelOf, runTitle, stepTitle, weakSteps, type Run, type RunStatus } from "@/lib/virtual-lab";

/** 가상 영상 실험실 첫 화면: 최근 결과 요약 · 먼저 고칠 조건 · 실험 기록. 영상 만들기·측정은 Mac (scripts/virtual-lab) */

const STATUS: Record<RunStatus, [string, string]> = {
  pending: ["Mac 대기 중", "text-sky-300"],
  working: ["Mac이 재는 중", "text-[#ffc53d]"],
  done: ["완료", "text-[#39FF14]"],
  failed: ["실패", "text-red-300"],
};

export default function LabHome() {
  const { ready, call } = useLabApi();
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    call("/api/admin/lab")
      .then((j) => alive && setRuns(j.runs))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [ready, call]);

  const last = runs?.find((r) => r.status === "done" && r.summary);
  const weak = last?.summary ? weakSteps(last.summary) : [];
  return (
    <LabPage>
      <LabHead href="/admin" back="대시보드" title="가상 영상 실험실" desc="정답을 아는 영상으로 앱의 측정이 어디서 틀리는지 찾아요." />
      <Link href="/admin/lab/new" className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-[var(--color-neon-green)] text-[17px] font-bold text-black">
        <Plus size={20} /> 새 실험
      </Link>
      {error && <LabError>{error}</LabError>}
      {!runs && !error && <Loader2 className="mx-auto my-8 animate-spin text-gray-400" aria-label="불러오는 중" />}

      {last?.summary && (
        <section className="glass-card overflow-hidden">
          <Link href={`/admin/lab/${last.id}`} className="flex flex-col gap-3.5 p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-semibold">최근 결과</h2>
              <span className="text-[13px] text-gray-400">{runTitle(last)}</span>
            </div>
            <Stats s={last.summary} />
          </Link>
          {weak.length > 0 ? (
            <>
              <p className="px-4 pb-2 text-[13px] font-semibold text-[#ffc53d]">먼저 고칠 조건</p>
              {weak.map((w) => (
                <Link key={w.cond + w.step} href={`/admin/lab/${last.id}#${w.cond}`} className="flex items-center gap-3 border-t border-white/10 px-4 py-3 hover:bg-white/5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{stepTitle(last.config.mode, w.cond, w.step)}</span>
                    <span className="block text-[13px] text-gray-400">
                      {w.measured === w.n ? `${w.n}개 모두 측정됨` : `${w.n}개 중 ${w.n - w.measured}개는 측정 실패`}
                    </span>
                  </span>
                  <span className={`font-mono text-[17px] font-bold ${LEVEL_TEXT[levelOf(w)]}`}>{pct(w.med)}</span>
                  <ChevronRight size={16} className="text-gray-400" />
                </Link>
              ))}
            </>
          ) : (
            <p className="px-4 pb-4 text-[13px] text-[#39FF14]">기준을 벗어난 조건이 없어요.</p>
          )}
        </section>
      )}

      {runs && (
        <section className="flex flex-col gap-2.5">
          <h2 className="font-semibold">실험 기록</h2>
          {!runs.length ? (
            <p className="glass-card p-4 text-sm text-gray-400">아직 실험이 없어요. 새 실험을 눌러 첫 실험을 만들어 보세요.</p>
          ) : (
            <div className="glass-card divide-y divide-white/10 overflow-hidden">
              {runs.map((r) => (
                <Link key={r.id} href={`/admin/lab/${r.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-white/5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{runTitle(r)}</span>
                    <span className="block text-[13px] text-gray-400">{condNames(r.config)}</span>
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
