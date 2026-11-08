"use client";

/**
 * 화면 전환: 새 화면이 엄지 구석에서 반대편 위(골대 쪽)로 대각선으로 들어오고, 공 하나가 같은 길로 날아간다.
 * 관리자 화면은 그대로 둔다.
 */
import { usePathname } from "next/navigation";

export default function Template({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (path?.startsWith("/admin")) return children;
  return (
    <>
      <div className="diag-in">{children}</div>
      <span className="diag-ball" aria-hidden />
    </>
  );
}
