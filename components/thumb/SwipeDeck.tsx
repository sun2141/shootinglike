"use client";

/**
 * 좌우로 넘기는 카드 — 세로 스크롤 없이 한 화면에 안 들어가는 내용을 나눠 담는다.
 * 카드 높이는 가운데 영역에 맞고, 아래 이름표(엄지 쪽)를 눌러도 넘어간다.
 */
import { Children, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export function SwipeDeck({
  children,
  labels,
  onIndex,
  className,
}: {
  children: React.ReactNode;
  labels?: string[];
  onIndex?: (i: number) => void;
  className?: string;
}) {
  const cards = Children.toArray(children).filter(Boolean);
  const ref = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState(0);

  const onScroll = () => {
    const el = ref.current;
    if (!el || !el.clientWidth) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== idx) {
      setIdx(i);
      onIndex?.(i);
    }
  };
  const go = (i: number) => {
    const el = ref.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-2", className)}>
      <div
        ref={ref}
        onScroll={onScroll}
        className="no-scrollbar flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain"
      >
        {cards.map((c, i) => (
          <div key={i} className="flex h-full w-full shrink-0 snap-center snap-always flex-col overflow-hidden" aria-hidden={i !== idx}>
            {c}
          </div>
        ))}
      </div>
      {cards.length > 1 && (
        <div className="flex shrink-0 items-center justify-center gap-1.5" role="tablist">
          {cards.map((_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === idx}
              onClick={() => go(i)}
              className={cn(
                "h-8 rounded-full px-3 text-xs transition-colors",
                i === idx ? "bg-white font-bold text-black" : "bg-white/10 text-gray-400",
                !labels?.[i] && "w-8 px-0",
              )}
            >
              {labels?.[i] ?? i + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** 넘기는 카드 한 장의 기본 모양 */
export function DeckCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex h-full flex-col rounded-2xl border border-white/10 bg-white/5 p-4", className)}>{children}</div>;
}
