import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import type { Advice, Look } from "@/lib/precheck";

/** 고른 영상 검사 결과 한 줄 — 고칠 점은 가장 큰 것 하나만. look: undefined 보는 중, null 볼 수 없었음(아무 말도 안 한다) */
export function AdviceLine({ look, advice, fps }: { look: Look | null | undefined; advice: Advice | null; fps: number | null | undefined }) {
  if (look === undefined)
    return (
      <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-gray-400 lefty:flex-row-reverse">
        <Loader2 size={14} className="shrink-0 animate-spin" /> 영상을 살펴보고 있어요
      </p>
    );
  if (!advice) return null;
  if (advice.level === "ok")
    return (
      <p className="mt-1.5 flex items-center gap-1.5 text-[13px] font-bold text-[var(--color-neon-green)] lefty:flex-row-reverse">
        <CheckCircle2 size={15} className="shrink-0" /> {advice.title}
        {fps ? ` · ${Math.round(fps)}fps` : ""}
      </p>
    );
  const bad = advice.level === "bad";
  return (
    <div role="status" className={`mt-1.5 flex items-start gap-2 rounded-xl px-3 py-2 text-left text-[13px] ${bad ? "bg-red-400/15 text-red-100" : "bg-yellow-300/10 text-yellow-100"}`}>
      <AlertTriangle size={15} className={`mt-0.5 shrink-0 ${bad ? "text-red-300" : "text-yellow-300"}`} />
      <span className="break-keep">
        <strong>{advice.title}.</strong> {advice.fix}
      </span>
    </div>
  );
}
