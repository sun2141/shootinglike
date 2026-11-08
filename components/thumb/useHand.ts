"use client";

import { useSyncExternalStore } from "react";
import { readHand, subscribeHand, type Hand } from "@/lib/hand";

/** 저장된 손 — 서버·하이드레이션 중엔 "unknown", 고른 적 없으면 null */
export function useStoredHand(): Hand | null | "unknown" {
  return useSyncExternalStore(subscribeHand, readHand, () => "unknown" as const);
}

/** 지금 쓰는 손 (고른 적 없으면 오른엄지) */
export function useHand(): Hand {
  const h = useStoredHand();
  return h === "left" ? "left" : "right";
}
