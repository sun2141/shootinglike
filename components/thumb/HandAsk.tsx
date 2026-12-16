"use client";

import { usePathname } from "next/navigation";
import { saveHand, type Hand } from "@/lib/hand";
import { useStoredHand } from "./useHand";

/**
 * 첫 실행 때 한 번: "어느 손 엄지로 쓰세요?"
 * 두 버튼이 각자 그 엄지의 아래 구석에 있어서, 쥔 손 엄지가 바로 닿는 쪽을 누르면 된다.
 * 관리자 화면·공유 체크리스트(/share)에서는 묻지 않는다.
 */
export function HandAsk() {
  const stored = useStoredHand();
  const path = usePathname();
  if (stored !== null || path?.startsWith("/admin") || path?.startsWith("/share")) return null;

  const pick = (h: Hand) => saveHand(h);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hand-ask-title"
      className="fixed inset-0 z-50 flex flex-col justify-between bg-black/85 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-[max(24px,env(safe-area-inset-top))] backdrop-blur-sm"
    >
      <div className="mx-auto w-full max-w-xl text-center">
        <p className="text-xs font-bold tracking-widest text-[var(--color-neon-green)]">한손 모드</p>
        <h2 id="hand-ask-title" className="mt-2 text-2xl font-bold">
          어느 손 엄지로 쓰세요?
        </h2>
        <p className="mt-2 break-keep text-sm text-gray-400">
          버튼이 그 엄지 쪽 아래 구석에 모이고, 화면은 반대편 위 골대 쪽으로 펼쳐져요.
          <br />
          언제든 아래 ⇄ 버튼으로 바꿀 수 있어요.
        </p>
      </div>

      {/* 대각선 두 줄: 각 엄지 구석 → 반대편 위 */}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none mx-auto min-h-0 w-full max-w-xl flex-1 opacity-40" aria-hidden>
        <path d="M88 96 Q70 40 14 6" stroke="var(--color-neon-green)" strokeWidth="1.5" strokeDasharray="4 4" fill="none" vectorEffect="non-scaling-stroke" />
        <path d="M12 96 Q30 40 86 6" stroke="var(--color-neon-blue)" strokeWidth="1.5" strokeDasharray="4 4" fill="none" vectorEffect="non-scaling-stroke" />
      </svg>

      {/* 두 버튼은 화면 아래에서 40% 안팎 높이 — 엄지가 가장 편한 가운데쯤 */}
      <div className="mx-auto mb-[30dvh] flex w-full max-w-xl items-end justify-between gap-3">
        <button
          type="button"
          onClick={() => pick("left")}
          className="flex h-28 w-[46%] flex-col items-start justify-end rounded-3xl rounded-bl-md border-2 border-[var(--color-neon-blue)] bg-[var(--color-neon-blue)]/10 p-4 text-left active:scale-95"
        >
          <span className="text-xl font-extrabold">왼엄지</span>
          <span className="text-xs text-gray-400">왼손으로 쥐어요</span>
        </button>
        <button
          type="button"
          onClick={() => pick("right")}
          className="flex h-28 w-[46%] flex-col items-end justify-end rounded-3xl rounded-br-md border-2 border-[var(--color-neon-green)] bg-[var(--color-neon-green)]/10 p-4 text-right active:scale-95"
        >
          <span className="text-xl font-extrabold">오른엄지</span>
          <span className="text-xs text-gray-400">오른손으로 쥐어요</span>
        </button>
      </div>
    </div>
  );
}
