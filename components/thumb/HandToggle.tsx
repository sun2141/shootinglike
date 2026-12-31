"use client";

import { ArrowLeftRight } from "lucide-react";
import { saveHand } from "@/lib/hand";
import { cn } from "@/lib/utils";
import { useHand } from "./useHand";

/** 엄지 구석의 작은 손 바꾸기 버튼 — 누르면 버튼 무리가 반대쪽 아래 구석으로 옮겨 간다 */
export function HandToggle({ className }: { className?: string }) {
  const hand = useHand();
  const next = hand === "left" ? "right" : "left";
  return (
    <button
      type="button"
      onClick={() => saveHand(next)}
      aria-label={`${next === "left" ? "왼엄지" : "오른엄지"}로 바꾸기`}
      className={cn(
        "flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-transform active:scale-95",
        "border-transparent bg-white/[0.08] text-gray-200",
        className,
      )}
    >
      <ArrowLeftRight size={15} />
      <span suppressHydrationWarning>{hand === "left" ? "왼엄지" : "오른엄지"}</span>
    </button>
  );
}
