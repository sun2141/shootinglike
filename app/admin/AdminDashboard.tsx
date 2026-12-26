"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ChevronRight, Copy, Gauge, Loader2, RefreshCw, Wrench } from "lucide-react";
import { AskAI } from "@/components/admin/AskAI";
import { FieldSummary } from "@/components/admin/field";
import { LEVEL_TEXT } from "@/components/admin/lab";
import { useOverview, type LabOverview } from "@/components/admin/overview";
import { TokenBox } from "@/components/admin/TokenBox";
import { adminStatus, type Auto, type Need, type Tone } from "@/lib/admin-status";
import { overall, sessionsOf, statsOf } from "@/lib/field";
import { syncField, useField } from "@/lib/field-client";
import { loadProfiles } from "@/lib/lens/profile";

/**
 * 관리자 홈. 세 가지만: ① 측정이 얼마나 정확하고 무엇을 고칠지 ② 내가 할 일(누르면 바로) ③ 알아서 돌아가는 일.
 * 나머지(비용·DB·예전 도구)는 '도구와 설정'(/admin/more).
 */
export default function AdminDashboard({ configured, developmentOpen }: { configured: boolean; developmentOpen: boolean }) {
  const { data, error, loading, needToken, ready, load } = useOverview(configured);
  const field = useField();
  useEffect(() => {
    if (ready && !needToken) void syncField();
  }, [ready, needToken]);
  const st = data ? adminStatus(data) : null;
  const sessions = field ? sessionsOf(field, false) : [];
  const needs: Need[] = [];
  for (const s of sessions) {
    const w = statsOf(s.kicks).waiting;
    if (w) needs.push({ key: `field-${s.id}`, where: "폰", title: `${s.title} 영상 ${w}개 재기`, detail: "영상을 고르면 스피드건과 견줘요.", action: "이어서 하기", href: `/admin/field/${s.id}` });
  }
  if (ready && !loadProfiles().length) needs.push({ key: "lens", where: "폰", title: "내 폰 화각 재기", detail: "A4 종이를 한 번 찍어 두면 이 폰으로 찍은 영상이 더 정확해져요.", action: "재기", href: "/phone-check" });
  needs.push(...(st?.needs ?? []));

  return (
    <div className="safe-top min-h-screen break-keep px-4 pb-10">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
        <header className="flex items-center justify-between">
          <Link href="/" className="flex min-h-11 items-center gap-2 pr-4 text-sm text-gray-400 hover:text-white">
            <ArrowLeft size={18} /> 앱으로
          </Link>
          <button type="button" onClick={() => void load()} disabled={loading || needToken} aria-label="새로고침" className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-gray-300 disabled:opacity-40">
            {loading ? <Loader2 size={17} className="animate-spin" /> : <RefreshCw size={17} />}
          </button>
        </header>
        <TokenBox configured={configured} developmentOpen={developmentOpen} needToken={needToken} error={error} />
        {!needToken && (
          <>
            <Accuracy lab={data?.lab} field={field ? overall(sessions) : null} />

            <section className="flex flex-col gap-2.5">
              <h2 className="text-lg font-bold">내가 할 일{needs.length > 0 && <span className="ml-1.5 text-[#ffc53d]">{needs.length}</span>}</h2>
              <Link href="/admin/field" className="flex min-h-16 items-center justify-center gap-2 rounded-2xl bg-[var(--color-neon-green)] text-lg font-extrabold text-black active:scale-[0.98]">
                <Gauge size={22} /> 스피드건 현장 기록
              </Link>
              {!st ? (
                <div className="glass-card h-20 animate-pulse" aria-label="불러오는 중" />
              ) : needs.length ? (
                <ul className="glass-card divide-y divide-white/10 overflow-hidden">
                  {needs.map((n) => (
                    <NeedRow key={n.key} n={n} />
                  ))}
                </ul>
              ) : (
                <p className="glass-card flex items-center gap-2 p-4 text-sm text-gray-300">
                  <Check size={16} className="text-[#39FF14]" /> 밀린 일이 없어요.
                </p>
              )}
            </section>

            <section className="flex flex-col gap-2.5">
              <h2 className="text-lg font-bold">자동으로 하는 일</h2>
              {!st ? (
                <div className="glass-card h-28 animate-pulse" aria-label="불러오는 중" />
              ) : (
                <ul className="glass-card divide-y divide-white/10 overflow-hidden">
                  {st.autos.map((a) => (
                    <AutoRow key={a.key} a={a} />
                  ))}
                </ul>
              )}
            </section>

            <Link href="/admin/more" className="glass-card flex min-h-14 items-center gap-3 px-4 font-semibold hover:bg-white/5">
              <Wrench size={18} className="text-gray-400" />
              <span className="flex-1">도구와 설정</span>
              <ChevronRight size={16} className="text-gray-400" />
            </Link>
          </>
        )}
      </div>
    </div>
  );
}

const date = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

function Accuracy({ lab, field }: { lab?: LabOverview; field: ReturnType<typeof overall> | null }) {
  const [copied, setCopied] = useState(false);
  const h = lab?.history.list ?? [];
  const now = h.at(-1);
  const first = h[0];
  const top = Math.max(...h.map((x) => x.med), 0.001);
  return (
    <section className="flex flex-col gap-2.5">
      <h1 className="text-2xl font-bold">측정 정확도</h1>
      <div className="glass-card overflow-hidden">
        <Link href="/admin/field" className="flex items-start gap-2 p-4 hover:bg-white/5">
          <div className="min-w-0 flex-1">
            <h2 className="mb-1.5 text-[13px] text-gray-400">실제 킥, 스피드건과 비교</h2>
            {field ? <FieldSummary s={field} target /> : <div className="h-6 animate-pulse rounded bg-white/10" />}
          </div>
          <ChevronRight size={16} className="mt-0.5 shrink-0 text-gray-400" />
        </Link>
        <div className="border-t border-white/10 p-4">
          <h2 className="mb-1.5 text-[13px] text-gray-400">가상 영상, 정답과 비교</h2>
          {!lab ? (
            <div className="h-20 animate-pulse rounded bg-white/10" aria-label="불러오는 중" />
          ) : !now || !first ? (
            <p className="text-sm text-gray-300">아직 끝난 실험이 없어요.</p>
          ) : (
            <>
              <p className="font-semibold">
                {h.length < 2 ? `보통 오차 ${(now.med * 100).toFixed(1)}%예요.` : `보통 오차가 ${(first.med * 100).toFixed(1)}%에서 ${(now.med * 100).toFixed(1)}%로 ${now.med < first.med - 0.0005 ? "줄었어요" : now.med > first.med + 0.0005 ? "늘었어요" : "그대로예요"}.`}
              </p>
              <table className="mt-2 w-full text-[13px]">
                <thead className="sr-only">
                  <tr>
                    <th>날짜</th>
                    <th>보통 오차</th>
                    <th>오차 7% 안</th>
                  </tr>
                </thead>
                <tbody>
                  {h.map((x) => (
                    <tr key={x.code} title={`측정 코드 ${x.code}`}>
                      <td className="w-12 py-1 text-gray-400">{date(x.at)}</td>
                      <td className="py-1">
                        <span className="flex items-center gap-2">
                          <span className={`h-2.5 rounded-r ${x === now ? "bg-[#39FF14]" : "bg-zinc-500"}`} style={{ width: `${Math.max(2, (x.med / top) * 62)}%` }} />
                          <span className="font-mono">{(x.med * 100).toFixed(1)}%</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-1 text-right text-gray-400">
                        {x.within}/{x.n}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-[13px] text-gray-400">
                모두가 똑같이 잰 조건 {lab.history.conditions}개만 견줘요. 오른쪽은 오차가 7% 안인 영상 수예요.
                {lab.code && lab.code !== now.code && ` 새 코드는 다시 재는 중이에요(${lab.auto.done}/${lab.auto.total}).`}
              </p>
            </>
          )}
        </div>
        {lab && lab.total > 0 && (
          <div className="border-t border-white/10">
            <div className={`flex items-baseline justify-between gap-2 px-4 pt-4 ${lab.top.length ? "pb-1" : "pb-4"}`}>
              <h2 className="font-semibold">{lab.todo ? `고칠 조건 ${lab.todo}개` : "고칠 조건이 없어요"}</h2>
              <span className="text-[13px] text-gray-400">
                {lab.total}개 중 {lab.good}개는 정확해요
              </span>
            </div>
            {lab.top.map((f) => (
              <Link key={f.key} href={`/admin/lab/fixes#${f.key}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-white/5">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium">{f.title}</span>
                  <span className="block text-[13px] text-gray-400">{f.evidence}</span>
                </span>
                <span className={`font-mono text-[17px] font-bold ${LEVEL_TEXT[f.level]}`}>{f.med === null ? "실패" : `${(f.med * 100).toFixed(1)}%`}</span>
              </Link>
            ))}
            {lab.order && (
              <div className="flex flex-col gap-2 p-4 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(lab.order!).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2500);
                    });
                  }}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white text-[15px] font-bold text-black active:scale-[0.98]"
                >
                  {copied ? <Check size={17} /> : <Copy size={17} />} {copied ? "복사했어요. Claude에 붙여 넣으세요" : "고칠 내용 복사하기"}
                </button>
                <details>
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm text-gray-300 underline">다른 AI 의견도 듣기</summary>
                  <AskAI prompt={`${lab.order}\n\n코드는 없으니 고치지 말고, 각 조건의 가장 그럴듯한 원인과 확인할 방법을 짧게 알려 주세요. 모르는 것은 모른다고 해 주세요.`} />
                </details>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function NeedRow({ n }: { n: Need }) {
  const [copied, setCopied] = useState(false);
  const body = (
    <>
      <span className={`mt-0.5 h-6 shrink-0 rounded-md px-1.5 text-[13px] font-bold leading-6 ${n.where === "폰" ? "bg-[#ffc53d] text-black" : "border border-white/25 text-gray-300"}`}>{n.where}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{n.title}</span>
        <span className="block text-[13px] text-gray-400">{n.detail}</span>
        {n.code && (
          <button type="button" onClick={() => void navigator.clipboard?.writeText(n.code!).then(() => setCopied(true))} className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg bg-black/40 px-3 text-left">
            <code className="min-w-0 flex-1 truncate font-mono text-[13px]">{n.code}</code>
            <span className="shrink-0 text-[13px] text-gray-300">{copied ? "복사됨" : "복사"}</span>
          </button>
        )}
      </span>
      {n.action && <span className="shrink-0 self-center rounded-xl bg-white px-3 py-2.5 text-sm font-bold text-black">{n.action}</span>}
    </>
  );
  return (
    <li>
      {n.href ? (
        <Link href={n.href} className="flex items-start gap-3 p-4 hover:bg-white/5">
          {body}
        </Link>
      ) : (
        <div className="flex items-start gap-3 p-4">{body}</div>
      )}
    </li>
  );
}

const DOT: Record<Tone, string> = { ok: "bg-[#39FF14]", wait: "bg-sky-400", warn: "bg-[#ffc53d]", off: "bg-gray-500" };
function AutoRow({ a }: { a: Auto }) {
  const body = (
    <>
      <span className={`mt-[7px] h-2.5 w-2.5 shrink-0 rounded-full ${DOT[a.tone]}`} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{a.title}</span>
        <span className="block text-sm text-gray-200">{a.status}</span>
        {a.detail && <span className="block text-[13px] text-gray-400">{a.detail}</span>}
      </span>
      {a.href && <ChevronRight size={16} className="mt-1 shrink-0 text-gray-400" />}
    </>
  );
  return (
    <li>
      {a.href ? (
        <Link href={a.href} className="flex items-start gap-3 p-4 hover:bg-white/5">
          {body}
        </Link>
      ) : (
        <div className="flex items-start gap-3 p-4">{body}</div>
      )}
    </li>
  );
}
