"use client";

import { usePathname } from "next/navigation";
import { saveHand, type Hand } from "@/lib/hand";
import { useStoredHand } from "./useHand";
import { useMember } from "@/components/useMember";

/**
 * 첫 실행 때 한 번: "어느 손 엄지로 쓰세요?"
 * 두 버튼이 각자 그 엄지의 아래 구석에 있어서, 쥔 손 엄지가 바로 닿는 쪽을 누르면 된다.
 * 관리자 화면·공유 체크리스트(/share)와 로그인한 회원에게는 묻지 않는다 (아래 줄 버튼으로 언제든 바꾼다).
 */
export function HandAsk() {
  const stored = useStoredHand();
  const path = usePathname();
  const member = useMember();
  if (stored !== null || member !== null || path?.startsWith("/admin") || path?.startsWith("/share")) return null;

  const pick = (h: Hand) => saveHand(h);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hand-ask-title"
      className="kick-ui fixed inset-0 z-50 flex flex-col justify-between bg-pitch px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-[max(24px,env(safe-area-inset-top))]"
    >
      <div className="mx-auto w-full max-w-xl text-center">
        <h2 id="hand-ask-title" className="mt-6 text-[28px] font-bold tracking-tight">
          어느 손 엄지로 쓰세요?
        </h2>
        <p className="mt-2 break-keep text-sm text-gray-400">
          버튼을 그 엄지가 닿는 쪽에 모아 둘게요.
          <br />
          언제든 화면 아래에서 바꿀 수 있어요.
        </p>
      </div>

      {/* 대각선 두 줄: 각 엄지 구석 → 반대편 위 */}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none mx-auto min-h-0 w-full max-w-xl flex-1 opacity-40" aria-hidden>
        <path d="M88 96 Q70 40 14 6" stroke="var(--color-chalk)" strokeWidth="1.5" strokeDasharray="4 6" fill="none" vectorEffect="non-scaling-stroke" />
        <path d="M12 96 Q30 40 86 6" stroke="var(--color-chalk)" strokeWidth="1.5" strokeDasharray="4 6" fill="none" vectorEffect="non-scaling-stroke" />
      </svg>

      {/* 두 버튼은 화면 아래에서 40% 안팎 높이 — 엄지가 가장 편한 가운데쯤 */}
      <div className="mx-auto mb-[30dvh] flex w-full max-w-xl items-end justify-between gap-3">
        <button
          type="button"
          onClick={() => pick("left")}
          className="flex h-28 w-[46%] flex-col items-start justify-end rounded-3xl bg-chalk text-pitch p-4 text-left active:scale-95"
        >
          <span className="text-xl font-extrabold">왼엄지</span>
          <span className="text-[13px] opacity-70">왼손으로 쥐어요</span>
        </button>
        <button
          type="button"
          onClick={() => pick("right")}
          className="flex h-28 w-[46%] flex-col items-end justify-end rounded-3xl bg-chalk text-pitch p-4 text-right active:scale-95"
        >
          <span className="text-xl font-extrabold">오른엄지</span>
          <span className="text-[13px] opacity-70">오른손으로 쥐어요</span>
        </button>
      </div>
    </div>
  );
}
