import Link from "next/link";
import { ChevronRight } from "lucide-react";

const cls = "flex min-h-14 short:min-h-12 w-full items-center justify-between gap-2 panel rounded-xl px-4 py-2 text-left transition-transform active:scale-[0.98]";

/** 측정 첫 화면에서 회원에게 보이는 보조 항목 한 줄 (접어 둔 안내 열기, 다른 화면으로) */
export function QuickRow({ title, sub, href, onClick }: { title: string; sub?: string } & ({ href: string; onClick?: never } | { onClick: () => void; href?: never })) {
  const body = (
    <>
      <span className="min-w-0 break-keep leading-tight">
        <span className="block text-[15px] font-bold">{title}</span>
        {sub && <span className="mt-0.5 block text-xs text-gray-400">{sub}</span>}
      </span>
      <ChevronRight size={16} className="shrink-0 text-ball" />
    </>
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}
