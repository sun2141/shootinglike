"use client";

/**
 * 가로세로 비율을 지키며 남는 공간에 꼭 맞는 상자 (영상 + 겹쳐 그리는 캔버스용).
 * 높이가 모자라면 높이에, 너비가 모자라면 너비에 맞춘다 — 스크롤 없는 화면에서 영상이 넘치지 않게.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export function FitBox({
  aspect,
  children,
  className,
  boxClassName,
}: {
  aspect: number;
  children: React.ReactNode;
  className?: string;
  boxClassName?: string;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState<{ w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAvail({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 영상 크기를 아직 모르거나(0) 잘못 읽히면 16:9 로 — 상자가 사라지지 않게
  const ar = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  let w = 0;
  let h = 0;
  if (avail) {
    w = Math.min(avail.w, avail.h * ar);
    h = w / ar;
  }
  return (
    <div ref={outer} className={cn("relative flex min-h-0 w-full flex-1 items-center justify-center", className)}>
      <div className={cn("relative overflow-hidden", boxClassName)} style={avail ? { width: w, height: h } : { width: "100%", aspectRatio: ar }}>
        {children}
      </div>
    </div>
  );
}
