/**
 * 한손 화면 틀 — 스크롤 없이 한 화면(100dvh).
 *
 *   ┌──────────────┐   위(top): 반대편 위 구석 = '골대' 자리. 제목·안내·결과처럼 보기만 하는 것.
 *   │ 골대 ◥       │   가운데(children): 남는 높이를 다 쓴다 (영상·그림·넘기는 카드).
 *   │      ↗       │   아래(dock): 엄지 구석. 누르는 것은 모두 여기.
 *   │   [버튼][버튼]│   맨 아래 줄: 뒤로 · 손 바꾸기.
 *   └──────────────┘
 * 오른엄지가 기본, 왼엄지면 lefty: 로 좌우가 뒤집힌다.
 * 화면 뒤에 엄지 구석 → 반대편 위로 휘는 점선(공의 길)을 옅게 깐다.
 */
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { HandToggle } from "./HandToggle";

type Back = { label: string; href: string; onClick?: never } | { label: string; onClick: () => void; href?: never };

export function ThumbScreen({
  top,
  children,
  dock,
  back,
  extra,
  className,
}: {
  top?: React.ReactNode;
  children?: React.ReactNode;
  dock?: React.ReactNode;
  back?: Back;
  /** 맨 아래 줄 안쪽에 붙는 작은 보조 동작 */
  extra?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative mx-auto flex h-dvh w-full max-w-xl flex-col overflow-hidden px-4 pb-[max(10px,env(safe-area-inset-bottom))] pt-[max(14px,env(safe-area-inset-top))]",
        className,
      )}
    >
      <ShotTrail />
      {top && <header className="relative z-10 flex shrink-0 flex-col items-start pb-3 text-left lefty:items-end lefty:text-right">{top}</header>}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col">{children}</main>
      <footer className="relative z-10 flex shrink-0 flex-col items-stretch gap-2 pt-3">
        {dock && <div className="flex w-full max-w-[22.5rem] flex-col gap-2 self-end lefty:self-start">{dock}</div>}
        <div className="flex items-center justify-end gap-2 lefty:flex-row-reverse">
          {extra}
          {back && <BackButton back={back} />}
          <HandToggle />
        </div>
      </footer>
    </div>
  );
}

function BackButton({ back }: { back: Back }) {
  const cls =
    "flex h-11 items-center gap-1 rounded-full border border-white/15 bg-white/5 pl-2 pr-3.5 text-sm text-gray-200 transition-transform active:scale-95";
  if (back.href)
    return (
      <Link href={back.href} className={cls}>
        <ChevronLeft size={18} />
        {back.label}
      </Link>
    );
  return (
    <button type="button" onClick={back.onClick} className={cls}>
      <ChevronLeft size={18} />
      {back.label}
    </button>
  );
}

/** 배경: 엄지 구석(공) → 반대편 위(골대)로 휘는 점선 */
function ShotTrail() {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden
      className="pointer-events-none absolute inset-0 z-0 h-full w-full opacity-[0.13] lefty:-scale-x-100"
    >
      <path d="M86 92 Q74 38 12 7" stroke="var(--color-neon-green)" strokeWidth="2" strokeDasharray="6 7" fill="none" vectorEffect="non-scaling-stroke" />
      <path d="M3 4.5 H21 V9.5" stroke="#fff" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
      <path d="M3 4.5 V9.5" stroke="#fff" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/* ── 엄지 독 버튼 ── */
const base =
  "flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 py-3 text-[15px] font-bold transition-transform active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40";
export const btnPrimary = `${base} bg-[var(--color-neon-green)] text-black`;
export const btnSecondary = `${base} border border-white/20 bg-white/5 text-white`;
export const btnLight = `${base} bg-white text-black`;

/**
 * 버튼 두 개 한 줄: 주 버튼이 엄지 쪽(오른엄지면 오른쪽).
 * 자식 순서는 [보조, 주] 로 넣는다.
 */
export function DockRow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex w-full gap-2 lefty:flex-row-reverse [&>*:last-child]:flex-[1.6] [&>*]:flex-1", className)}>{children}</div>;
}
