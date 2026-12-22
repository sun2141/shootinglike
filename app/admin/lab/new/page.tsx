"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { LabError, LabHead, LabPage, useLabApi } from "@/components/admin/lab";
import { DEGRADE, KICKS, SOURCES, VIRTUAL, stepCount, totalOf, type Condition, type Mode } from "@/lib/virtual-lab";

/** 새 실험: 가상 영상(기본 장면에서 고른 조건만 하나씩) 또는 기존 삼각대 영상 변형 */

const defaults = (c: Condition[]) => c.filter((x) => x.on).map((x) => x.id);

function Row({ on, title, desc, onClick }: { on: boolean; title: string; desc: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className="flex min-h-[60px] w-full items-center gap-3 border-t border-white/10 px-4 py-2.5 text-left hover:bg-white/5">
      <span className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-lg border-[1.5px] ${on ? "border-[#39FF14] bg-[#39FF14] text-black" : "border-zinc-500"}`}>
        {on && <Check size={16} strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-[13px] text-gray-400">{desc}</span>
      </span>
    </button>
  );
}

function Group({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <section className="glass-card overflow-hidden">
      <div className="px-4 pb-3 pt-3.5">
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-0.5 text-[13px] text-gray-400">{desc}</p>
      </div>
      {children}
    </section>
  );
}

const stepsText = (c: Condition) => c.steps.map((s) => s.label).join(", ") + (c.suffix ?? "");
const toggle = (a: string[], id: string) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]);

export default function LabNew() {
  const { call } = useLabApi();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("virtual");
  const [goal, setGoal] = useState<"adult" | "youth">("adult");
  const [conds, setConds] = useState<Record<Mode, string[]>>({ virtual: defaults(VIRTUAL), degrade: defaults(DEGRADE) });
  const [sources, setSources] = useState<string[]>(SOURCES.map((s) => s.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cfg = { mode, goal, conds: conds[mode], sources };
  const total = totalOf(cfg);
  const pick = (id: string) => setConds((c) => ({ ...c, [mode]: toggle(c[mode], id) }));

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await call("/api/admin/lab", { op: "create", ...cfg });
      router.push("/admin/lab");
    } catch (e) {
      setError(e instanceof Error ? e.message : "만들지 못했습니다.");
      setBusy(false);
    }
  };

  return (
    <LabPage>
      <LabHead href="/admin/lab" back="실험실" title="새 실험" />
      <div className="flex gap-1 rounded-2xl bg-[#1c1c1f] p-1">
        {(["virtual", "degrade"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={`min-h-12 flex-1 rounded-xl text-[15px] font-semibold ${mode === m ? "bg-white text-black" : "text-gray-300"}`}
          >
            {m === "virtual" ? "가상 영상" : "기존 영상 변형"}
          </button>
        ))}
      </div>

      {mode === "virtual" ? (
        <>
          <section className="glass-card px-4 py-3.5">
            <h2 className="font-semibold">기본 장면</h2>
            <p className="mt-1.5 text-sm text-gray-300">
              공 뒤 대각선 30°, 폰에서 공까지 6m, 폰 높이 1.2m, 골대까지 {goal === "adult" ? 20 : 15}m, 60fps, 1080p
            </p>
            <div className="mt-3 flex gap-2">
              {(["adult", "youth"] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={goal === g}
                  onClick={() => setGoal(g)}
                  className={`min-h-11 flex-1 rounded-xl border-[1.5px] text-sm ${goal === g ? "border-[#39FF14]" : "border-zinc-600"}`}
                >
                  {g === "adult" ? "성인 골대, 5호" : "유소년 골대, 4호"}
                </button>
              ))}
            </div>
          </section>
          <Group title="바꿔 볼 조건" desc="고른 조건만 하나씩 바꾸고 나머지는 기본 장면 그대로 둬요.">
            {VIRTUAL.map((c) => (
              <Row key={c.id} on={conds.virtual.includes(c.id)} title={c.name} desc={stepsText(c)} onClick={() => pick(c.id)} />
            ))}
          </Group>
        </>
      ) : (
        <>
          <Group title="원본 영상" desc="속도를 확정한 삼각대 영상이에요. 확정값과 비교해요.">
            {SOURCES.map((s) => (
              <Row key={s.id} on={sources.includes(s.id)} title={s.file} desc={`${s.kmh.toFixed(1)} km/h`} onClick={() => setSources((a) => toggle(a, s.id))} />
            ))}
          </Group>
          <Group title="입힐 변형" desc="변형은 한 번에 하나씩만 입혀요.">
            {DEGRADE.map((c) => (
              <Row key={c.id} on={conds.degrade.includes(c.id)} title={c.name} desc={stepsText(c)} onClick={() => pick(c.id)} />
            ))}
          </Group>
        </>
      )}

      <section className="flex flex-col gap-2.5">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-gray-300">
            {mode === "virtual" ? `단계 ${stepCount(cfg)}개, 단계마다 킥 ${KICKS}번` : `원본 ${sources.length}개, 변형 ${stepCount(cfg)}단계`}
          </span>
          <span className="font-mono text-xl font-bold">{total}개</span>
        </div>
        {error && <LabError>{error}</LabError>}
        <button
          type="button"
          onClick={() => void start()}
          disabled={!total || busy}
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-[var(--color-neon-green)] text-[17px] font-bold text-black disabled:opacity-40"
        >
          {busy && <Loader2 size={18} className="animate-spin" />} 만들고 측정하기
        </button>
        <p className="text-[13px] text-gray-400">Mac이 켜져 있어야 해요. 누르고 30분 안에 시작하고, 영상은 SD카드에 저장해요.</p>
      </section>
    </LabPage>
  );
}
