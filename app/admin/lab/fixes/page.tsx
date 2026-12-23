"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Copy, Loader2 } from "lucide-react";
import { LabError, LabHead, LabPage, LEVEL_TEXT, pct, useLabApi } from "@/components/admin/lab";
import { CONFIRM_KICKS, evidence, findings, workOrder, type Finding, type Findings } from "@/lib/virtual-lab/auto";
import type { Run } from "@/lib/virtual-lab";

/** 앱에서 고칠 것: 끝난 실험을 모두 모아 조건별로 정리하고, Claude·Codex 에게 넘길 작업 내용을 만든다 */

function Item({ f }: { f: Finding }) {
  const fixed = f.status === "fixed";
  return (
    <Link id={f.key} href={`/admin/lab/${f.runId}#${f.cond}`} className="glass-card flex scroll-mt-16 items-start gap-3 p-4 hover:bg-white/5">
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{f.title}</span>
        <span className="mt-0.5 block text-sm text-gray-300">{evidence(f)}</span>
        {fixed ? (
          <span className="mt-1.5 block text-[13px] text-gray-400">
            고치기 전 {f.before!.med === null ? "측정 안 됨" : pct(f.before!.med)}
            {f.before!.measured < f.before!.n && `, 실패 ${f.before!.n - f.before!.measured}개`}
          </span>
        ) : (
          <>
            <span className="mt-1.5 block text-[13px] text-gray-400">볼 곳: {f.what}</span>
            {f.status === "checking" && (
              <span className="mt-0.5 block text-[13px] text-[#ffc53d]">
                아직 확인 중 (킥 {f.now.n}/{CONFIRM_KICKS})
              </span>
            )}
            {f.before && (
              <span className="mt-0.5 block text-[13px] text-gray-400">이전 코드에서는 {f.before.med === null ? "측정 안 됨" : pct(f.before.med)}</span>
            )}
          </>
        )}
      </span>
      <span className={`font-mono text-[17px] font-bold ${LEVEL_TEXT[f.level]}`}>{pct(f.now.med)}</span>
      <ChevronRight size={16} className="mt-1 shrink-0 text-gray-400" />
    </Link>
  );
}

export default function LabFixes() {
  const { ready, call } = useLabApi();
  const [d, setD] = useState<Findings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    call("/api/admin/lab")
      .then((j) => alive && setD(findings(j.runs as Run[], j.auto?.code)))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [ready, call]);

  useEffect(() => {
    if (d && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [d]);

  const copy = async () => {
    if (!d) return;
    try {
      await navigator.clipboard.writeText(workOrder(d));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("복사하지 못했습니다. 브라우저에서 클립보드를 허용해 주세요.");
    }
  };

  const todo = d?.list.filter((f) => f.status !== "fixed") ?? [];
  const fixed = d?.list.filter((f) => f.status === "fixed") ?? [];
  return (
    <LabPage>
      <LabHead href="/admin/lab" back="실험실" title="앱에서 고칠 것" desc="끝난 실험을 모두 모아 오차가 큰 조건부터 보여 줘요." />
      {error && <LabError>{error}</LabError>}
      {!d && !error && <Loader2 className="mx-auto my-8 animate-spin text-gray-400" aria-label="불러오는 중" />}
      {d && !d.total && <p className="glass-card p-4 text-sm text-gray-400">아직 끝난 실험이 없어요. 자동 진행을 켜면 결과가 여기에 모여요.</p>}

      {todo.length > 0 && (
        <>
          <button type="button" onClick={() => void copy()} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-[var(--color-neon-green)] text-[17px] font-bold text-black">
            {copied ? <Check size={20} /> : <Copy size={20} />} {copied ? "복사했어요" : "작업 내용 복사하기"}
          </button>
          <p className="-mt-2 text-[13px] text-gray-400">Claude나 Codex 대화에 붙여 넣으면 이 목록대로 앱을 고칠 수 있어요. 고쳐서 배포하고 Mac에서 새 코드를 받으면 같은 영상으로 다시 재요.</p>
          <section className="flex flex-col gap-2.5">
            <h2 className="font-semibold">고칠 것 {todo.length}개</h2>
            {todo.map((f) => (
              <Item key={f.key} f={f} />
            ))}
          </section>
        </>
      )}
      {d && d.total > 0 && !todo.length && <p className="glass-card p-4 text-sm text-[#39FF14]">잰 조건 {d.total}개가 모두 기준 안이에요.</p>}
      {fixed.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="font-semibold">고쳐진 것 {fixed.length}개</h2>
          {fixed.map((f) => (
            <Item key={f.key} f={f} />
          ))}
        </section>
      )}
      {d?.code && (
        <p className="text-center text-[13px] text-gray-400">
          측정 코드 {d.code}
          {d.prev && `, 이전 ${d.prev}`}
        </p>
      )}
    </LabPage>
  );
}
