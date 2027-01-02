import Link from "next/link";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { SaveState } from "@/lib/my-records";

const small = "flex min-h-11 items-center justify-center rounded-xl px-3 text-sm font-bold active:scale-[0.97]";

/** 결과 그림 아래 한 줄: 회원은 저장 상태, 비회원은 (이 폰 최고 기록을) 저장할지 묻기 */
export function SaveStrip({
  state,
  dropped,
  ask,
  isBest,
  onRetry,
  onLater,
}: {
  state: SaveState | "saving";
  /** 저장이 아니라, 점을 고치기 전에 저장한 이 킥의 기록을 빼는 중 */
  dropped: boolean;
  /** 비회원에게 물어볼 이 폰의 최고 기록 (null 이면 묻지 않는다) */
  ask: number | null;
  /** 이번 결과가 그 최고 기록인지 */
  isBest: boolean;
  onRetry: () => void;
  onLater: () => void;
}) {
  if (state === "guest")
    return ask === null ? null : (
      <div className="shrink-0 rounded-2xl panel px-3 py-2">
        <p className="break-keep text-[13px] leading-snug text-gray-200">
          이 폰의 최고 기록 <b className="text-ball">{ask} km/h</b>를 계정에 저장할까요?
          {!isBest && <span className="text-gray-400"> 이번 기록은 옮겨지지 않아요.</span>}
        </p>
        <div className="mt-1.5 flex gap-2 lefty:flex-row-reverse">
          <button type="button" onClick={onLater} className={`${small} flex-1 bg-white/[0.09] text-gray-200`}>
            나중에
          </button>
          <Link href="/me" className={`${small} flex-[1.6] bg-ball/20 text-ball`}>
            내 기록에 저장
          </Link>
        </div>
      </div>
    );

  if (state === "saving" || state === "saved")
    return (
      <p role="status" className="flex shrink-0 items-center gap-1.5 text-[13px] text-gray-300 lefty:flex-row-reverse">
        {state === "saving" ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} className="text-ok" />}
        {dropped
          ? state === "saving"
            ? "먼저 저장한 이 킥의 기록을 빼는 중"
            : "먼저 저장한 이 킥의 기록을 내 기록에서 뺐어요"
          : state === "saving"
            ? "내 기록에 저장하는 중"
            : "내 기록에 저장됨"}
      </p>
    );

  return (
    <div role="alert" className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border border-orange-300/30 bg-orange-400/10 px-3 py-1.5 lefty:flex-row-reverse">
      <p className="break-keep text-[13px] leading-snug text-orange-100">
        {state === "account"
          ? dropped ? "다른 계정으로 바뀌어서 먼저 저장한 기록을 빼지 못했어요." : "다른 계정으로 바뀌어서 이 기록은 저장하지 않았어요."
          : state === "login"
            ? dropped ? "로그인이 풀려서 먼저 저장한 기록을 빼지 못했어요." : "로그인이 풀려서 이 기록을 저장하지 못했어요."
            : dropped ? "먼저 저장한 이 킥의 기록을 빼지 못했어요." : "내 기록에 저장하지 못했어요."}
      </p>
      {state === "failed" && (
        <button type="button" onClick={onRetry} className={`${small} shrink-0 bg-white/[0.12] text-chalk`}>
          {dropped ? "다시 시도" : "다시 저장"}
        </button>
      )}
      {state === "login" && (
        <Link href="/me" className={`${small} shrink-0 bg-white/[0.12] text-chalk`}>
          로그인
        </Link>
      )}
    </div>
  );
}
