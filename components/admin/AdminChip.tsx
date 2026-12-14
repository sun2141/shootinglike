"use client";

import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { useSyncExternalStore } from "react";

/**
 * 홈 아래 줄의 '관리자' 버튼 — 이 기기에 관리자 토큰이 저장돼 있을 때만 보인다 (일반 사용자에겐 안 보임).
 * 토큰은 /admin 에서 한 번 넣으면 localStorage 에 남는다. 실제 권한은 API 의 x-admin-token 이 막는다.
 */
const TOKEN_KEY = "freekickAdminReferenceToken";

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}
function hasToken() {
  try {
    return Boolean(localStorage.getItem(TOKEN_KEY));
  } catch {
    return false;
  }
}

export default function AdminChip({ className = "" }: { className?: string }) {
  const show = useSyncExternalStore(subscribe, hasToken, () => false);
  if (!show) return null;
  return (
    <Link
      href="/admin"
      className={`flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-[#0E3A1C]/40 bg-[#0E3A1C] px-3 text-xs font-bold text-white transition-transform active:scale-95 ${className}`}
    >
      <ShieldCheck size={15} />
      관리자
    </Link>
  );
}
