"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Settings2 } from "lucide-react";

/**
 * 홈 화면의 '관리' 버튼 — 관리자 토큰을 저장한 기기(관리자 본인 폰)에서만 보인다.
 * 일반 사용자에게는 아무것도 그리지 않는다. 토큰 키는 관리자 화면들과 같다.
 */
const TOKEN_KEY = "freekickAdminReferenceToken";

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}

export function AdminShortcut() {
  const has = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return Boolean(localStorage.getItem(TOKEN_KEY));
      } catch {
        return false;
      }
    },
    () => false,
  );
  if (!has) return null;
  return (
    <Link
      href="/admin"
      className="flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-[#0E3A1C]/40 bg-white/70 px-3 text-xs font-bold transition-transform active:scale-95"
    >
      <Settings2 size={15} />
      관리
    </Link>
  );
}
