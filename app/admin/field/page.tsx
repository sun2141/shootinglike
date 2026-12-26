"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Loader2, Plus } from "lucide-react";
import { day, LabError, LabHead, LabPage } from "@/components/admin/lab";
import { errColor, FieldSummary, SyncNote, signed } from "@/components/admin/field";
import { liveKicks, newId, overall, statsOf } from "@/lib/field";
import { saveSession, syncField, useField } from "@/lib/field-client";

/** 스피드건 현장 기록: 전체 정확도 · 새로 시작 · 지난 기록 */
export default function FieldHome() {
  const router = useRouter();
  const all = useField();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void syncField();
  }, []);

  const live = all?.filter((s) => !s.del) ?? [];
  const start = () => {
    const last = live[0];
    const at = new Date().toISOString();
    const id = newId();
    // 설정은 지난번 것을 그대로 쓴다 — 현장에서 바로 숫자부터 넣을 수 있게
    const ok = saveSession({ id, at, title: `${day(at)} 현장`, gun: last?.gun ?? "", unit: last?.unit ?? "kmh", aim: last?.aim ?? "line", goalKind: last?.goalKind ?? "adult", ball: last?.ball ?? "5", kicks: [] });
    if (ok) router.push(`/admin/field/${id}`);
    else setError("이 폰에 저장할 수 없어요. 비공개(시크릿) 창이면 보통 창에서 열어 주세요.");
  };
  const tot = overall(live);
  const side = live.filter((s) => s.aim === "side").length;
  return (
    <LabPage>
      <LabHead href="/admin" back="관리자 홈" title="스피드건 현장 기록" desc="차고 나서 스피드건 숫자를 넣고, 영상은 나중에 한꺼번에 골라 앱과 견줘요." />
      {error && <LabError>{error}</LabError>}
      <SyncNote />
      {!all && <Loader2 className="mx-auto my-8 animate-spin text-gray-400" aria-label="불러오는 중" />}
      {all && (
        <button type="button" onClick={start} className="flex min-h-16 items-center justify-center gap-2 rounded-2xl bg-[var(--color-neon-green)] text-lg font-extrabold text-black active:scale-[0.98]">
          <Plus size={22} /> 새 현장 시작
        </button>
      )}
      {tot.n > 0 && (
        <section className="glass-card flex flex-col gap-3 p-4">
          <h2 className="text-[13px] text-gray-400">지금까지 모두</h2>
          <FieldSummary s={tot} target />
          {side > 0 && <p className="text-[13px] text-gray-400">비스듬히 잰 현장 {side}개는 스피드건 숫자가 낮게 나와서 뺐어요.</p>}
        </section>
      )}
      {all && (
        <section className="flex flex-col gap-2.5">
          <h2 className="font-semibold">지난 기록</h2>
          {!live.length ? (
            <div className="glass-card flex flex-col gap-2 p-4 text-sm text-gray-300">
              <p>아직 기록이 없어요. 현장에서는 이렇게 해요.</p>
              <ol className="list-decimal space-y-1 pl-5 text-gray-400">
                <li>폰 기본 카메라로 60fps 영상을 찍어요. 킥마다 따로 찍어요.</li>
                <li>스피드건은 공 바로 뒤나 골대 뒤에서 공 길과 나란히 겨눠요.</li>
                <li>찰 때마다 숫자를 바로 넣어요. 넣은 시각으로 영상과 짝을 맞춰요.</li>
              </ol>
            </div>
          ) : (
            <div className="glass-card divide-y divide-white/10 overflow-hidden">
              {live.map((s) => {
                const st = statsOf(s.kicks);
                return (
                  <Link key={s.id} href={`/admin/field/${s.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-white/5">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{s.title}</span>
                      <span className="block text-[13px] text-gray-400">
                        킥 {liveKicks(s).length}개{st.n > 0 && `, 견준 것 ${st.n}개`}
                        {st.waiting > 0 && <span className="text-[#ffc53d]">, 영상 재기 {st.waiting}개 남음</span>}
                      </span>
                    </span>
                    {st.bias !== null && <span className={`font-mono text-[17px] font-bold ${errColor(st.bias)}`}>{signed(st.bias)}</span>}
                    <ChevronRight size={16} className="shrink-0 text-gray-400" />
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}
    </LabPage>
  );
}
