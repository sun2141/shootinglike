"use client";

import { useBest } from "@/components/useMember";

/** 회원 홈의 주인공: 내 최고 기록 (이 폰에 맞춰 둔 값이라 서버를 부르지 않는다) */
export function HomeBest() {
  const best = useBest();
  if (!best)
    return (
      <p className="break-keep text-[clamp(1.7rem,4.6dvh,2.4rem)] font-extrabold leading-tight tracking-tight">
        첫 프리킥을
        <br />
        재 볼까요?
      </p>
    );
  return (
    <>
      <p className="text-sm text-[#b9c6bd]">내 최고 기록</p>
      <p className="mt-1 font-num text-[clamp(5rem,17dvh,9.5rem)] leading-[1.02] tabular-nums">
        {best}
        <span className="ml-2 font-sans text-xl font-bold text-[#b9c6bd]">km/h</span>
      </p>
    </>
  );
}
