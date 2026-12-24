"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { LabError, LabHead, LabPage, LEVEL_BG, LEVEL_TEXT, Stats, day, loadRun, pct, useLabApi } from "@/components/admin/lab";
import { condNames, condsOf, levelOf, runTitle, type Item, type Run, type StepStat } from "@/lib/virtual-lab";

/** 실험 하나의 조건별 결과 */

function verdict(rows: StepStat[]): [string, string] {
  const bad = rows.filter((r) => r.cond !== "orig" && levelOf(r) !== "good");
  if (!bad.length) return ["모두 괜찮아요", LEVEL_TEXT.good];
  const lv = bad.some((r) => levelOf(r) === "bad") ? "bad" : "mid";
  return [bad.length === 1 ? `${bad[0].label}에서 약해요` : `${bad.length}단계가 약해요`, LEVEL_TEXT[lv]];
}

export default function LabResult() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { ready, call } = useLabApi();
  const [d, setD] = useState<{ run: Run; items: Item[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    loadRun(call, id)
      .then((x) => alive && setD(x))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [ready, call, id]);

  // 첫 화면의 '먼저 고칠 조건'에서 왔으면 그 조건으로
  useEffect(() => {
    if (d && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [d]);

  const again = async () => {
    setBusy(true);
    try {
      await call("/api/admin/lab", { op: "remeasure", id });
      router.push("/admin/lab");
    } catch (e) {
      setError(e instanceof Error ? e.message : "다시 재지 못했습니다.");
      setBusy(false);
    }
  };

  if (!d)
    return (
      <LabPage>
        <LabHead href="/admin/lab" back="실험실" title="조건별 결과" />
        {error ? <LabError>{error}</LabError> : <Loader2 className="mx-auto my-8 animate-spin text-gray-400" aria-label="불러오는 중" />}
      </LabPage>
    );

  const { run, items } = d;
  const virtual = run.config.mode === "virtual";
  const orig = run.summary?.steps.find((s) => s.cond === "orig");
  const groups = condsOf(run.config.mode)
    .map((c) => ({ c, rows: run.summary?.steps.filter((s) => s.cond === c.id) ?? [] }))
    .filter((g) => g.rows.length);
  const first = (s: StepStat) => items.find((i) => i.cond === s.cond && i.step === s.step)?.id;

  return (
    <LabPage>
      <LabHead
        href="/admin/lab"
        back="실험실"
        title={runTitle(run)}
        desc={`${day(run.createdAt)}, ${virtual ? (run.config.goal === "adult" ? "성인 골대, 5호 공" : "유소년 골대, 4호 공") : `원본 ${run.config.sources.length}개`}`}
      />
      {error && <LabError>{error}</LabError>}
      {run.status === "failed" && <LabError>{run.error ?? "Mac에서 실패했습니다."}</LabError>}
      {(run.status === "pending" || run.status === "working") && (
        <section className="glass-card flex flex-col gap-1.5 p-4">
          <h2 className="font-semibold">{run.status === "pending" ? "Mac이 가져가기를 기다리는 중" : "Mac이 영상을 만들고 재는 중"}</h2>
          <p className="text-sm text-gray-400">
            {run.status === "pending" ? "Mac이 켜져 있고 SD카드가 꽂혀 있으면 30분 안에 시작해요." : "다 끝나면 결과가 한 번에 올라와요."}
          </p>
          <p className="text-[13px] text-gray-400">바꿔 보는 조건: {condNames(run.config)}</p>
        </section>
      )}

      {run.summary && run.status !== "failed" && (
        <>
          <Stats s={run.summary} />
          <p className="text-[13px] text-gray-400">
            막대는 {virtual ? "정답" : "확정"} 속도와의 차이예요. 짧을수록 정확해요. 줄을 누르면 영상을 볼 수 있어요.
          </p>
          {groups.map(({ c, rows }) => {
            const [msg, cls] = verdict(rows);
            return (
              <section key={c.id} id={c.id} className="glass-card scroll-mt-16 px-4 pb-2 pt-3.5">
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <h2 className="font-semibold">{c.name}</h2>
                  <span className={`text-[13px] font-semibold ${cls}`}>{msg}</span>
                </div>
                {(orig ? [orig, ...rows] : rows).map((s) => {
                  const lv = levelOf(s);
                  return (
                    <Link
                      key={s.cond + s.step}
                      href={`/admin/lab/${run.id}/${first(s)}`}
                      className="grid min-h-11 grid-cols-[minmax(3.25rem,auto)_minmax(0,1fr)_3.5rem_2.75rem] items-center gap-2.5 text-sm"
                    >
                      <span>
                        {s.label}
                        {c.id === "speed" && <span className="sr-only"> km/h</span>}
                      </span>
                      <span className="block h-2.5 overflow-hidden rounded-full bg-white/10">
                        <span className={`block h-full rounded-full ${LEVEL_BG[lv]}`} style={{ width: `${Math.min(100, (s.med ?? 0) * 500)}%` }} />
                      </span>
                      <span className={`text-right font-mono font-bold ${LEVEL_TEXT[lv]}`}>{pct(s.med)}</span>
                      <span className="text-right text-[13px] text-red-300">{s.measured < s.n ? `실패 ${s.n - s.measured}` : ""}</span>
                    </Link>
                  );
                })}
              </section>
            );
          })}
          <button
            type="button"
            onClick={() => void again()}
            disabled={busy}
            className="min-h-[52px] rounded-2xl border-[1.5px] border-zinc-500 text-[15px] font-semibold hover:bg-white/5 disabled:opacity-40"
          >
            고친 뒤 같은 영상으로 다시 측정
          </button>
          {run.version && <p className="text-center text-[13px] text-gray-400">측정 코드 {run.version}</p>}
        </>
      )}
    </LabPage>
  );
}
