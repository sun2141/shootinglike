"use client";

import { useSyncExternalStore } from "react";
import { memberMark, readLocalBest, subscribeMember } from "@/lib/my-records";

/**
 * 이 기기에서 로그인한 회원 id. 비회원 null, 아직 모르면(서버·하이드레이션 중) undefined.
 * 촬영 안내처럼 볼 때마다 같은 설명은 회원에게 접어 둔다 — undefined 일 때는 안내를 그리지 않아 깜박이지 않는다.
 */
export function useMember(): string | null | undefined {
  return useSyncExternalStore<string | null | undefined>(subscribeMember, memberMark, () => undefined);
}

/** 이 폰에 있는 내 최고 기록 (회원이면 그 계정의 것) */
export function useBest(): number | null {
  return useSyncExternalStore(subscribeMember, () => readLocalBest()?.kmh ?? null, () => null);
}
