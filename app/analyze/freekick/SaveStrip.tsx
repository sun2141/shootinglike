import Link from "next/link";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { SaveState } from "@/lib/my-records";

const small = "flex min-h-11 items-center justify-center rounded-xl px-3 text-sm font-bold active:scale-[0.97]";

/** 결과 그림 아래 한 줄: 회원은 저장 상태, 비회원은 (이 폰 최고 기록을) 저장할지 묻기 */
export function SaveStrip({
  state,
  ask,
  isBest,
  onRetry,
  onLater,
}: {
  state: SaveState | "saving";
  /** 비회원에게 물어볼 이 폰의 최고 기록 (null 이면 묻지 않는다) */
  ask: number | null;
  /** 이번 결과가 그 최고 기록인지 */
  isBest: boolean;
  onRetry: () => void;
  onLater: () => void;
}) {
  if (state === "guest")
    return ask === null ? null : (
      <div className="shrink-0 rounded-2xl border border-white/10 bg-white/[0.05] px-3 py-2">
        <p className="break-keep text-[13px] leading-snug text-gray-200">
          이 폰의 최고 기록 <b className="text-[var(--color-neon-green)]">{ask} km/h</b>를 계정에 저장할까요?
          {!isBest && <span className="text-gray-400"> 이번 기록은 옮겨지지 않아요.</span>}
        </p>
        <div className="mt-1.5 flex gap-2 lefty:flex-row-reverse">
          <button type="button" onClick={onLater} className={`${small} flex-1 border border-white/20 text-gray-200`}>
            나중에
          </button>
          <Link href="/me" className={`${small} flex-[1.6] bg-white text-black`}>
            내 기록에 저장
          </Link>
        </div>
      </div>
    );

  if (state === "saving" || state === "saved")
    return (
      <p role="status" className="flex shrink-0 items-center gap-1.5 text-[13px] text-gray-300 lefty:flex-row-reverse">
        {state === "saving" ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} className="text-[var(--color-neon-green)]" />}
        {state === "saving" ? "내 기록에 저장하는 중" : "내 기록에 저장됨"}
      </p>
    );

  return (
    <div role="alert" className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border border-orange-300/30 bg-orange-400/10 px-3 py-1.5 lefty:flex-row-reverse">
      <p className="break-keep text-[13px] leading-snug text-orange-100">
        {state === "account"
          ? "다른 계정으로 바뀌어서 이 기록은 저장하지 않았어요."
          : state === "login"
            ? "로그인이 풀려서 이 기록을 저장하지 못했어요."
            : "내 기록에 저장하지 못했어요."}
      </p>
      {state === "failed" && (
        <button type="button" onClick={onRetry} className={`${small} shrink-0 border border-white/20 text-white`}>
          다시 저장
        </button>
      )}
      {state === "login" && (
        <Link href="/me" className={`${small} shrink-0 border border-white/20 text-white`}>
          로그인
        </Link>
      )}
    </div>
  );
}
