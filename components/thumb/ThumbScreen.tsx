/**
 * 한손 화면 틀 — 스크롤 없이 한 화면(100dvh).
 *   위(top) 제목·안내, 가운데(children) 남는 높이, 아래(dock) 누르는 것, 맨 아래 띠: 뒤로 · 손 바꾸기.
 * dock 은 화면 아래쪽 1/3 에서 시작한다. 가운데에 넣을 것이 많은 화면은 snug 로 dock 높이만큼만 쓴다.
 * 오른엄지가 기본, 왼엄지면 lefty: 로 좌우가 뒤집힌다.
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
  snug,
  back,
  extra,
  className,
}: {
  top?: React.ReactNode;
  children?: React.ReactNode;
  dock?: React.ReactNode;
  /** dock 아래 빈자리 없이 가운데를 넓게 */
  snug?: boolean;
  back?: Back;
  /** 맨 아래 줄 안쪽에 붙는 작은 보조 동작 */
  extra?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "kick-ui relative mx-auto flex night h-dvh w-full max-w-xl flex-col overflow-hidden px-4 pt-[max(14px,env(safe-area-inset-top))]",
        className,
      )}
    >
      {top && <header className="relative z-10 flex shrink-0 flex-col items-start pb-3 text-left lefty:items-end lefty:text-right">{top}</header>}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col">{children}</main>
      <footer className={cn("relative z-10 flex shrink-0 flex-col items-stretch pt-3", !snug && "min-h-[38dvh]")}>
        {dock && <div className="flex w-full flex-col gap-2.5">{dock}</div>}
        <div className="min-h-3 flex-1" aria-hidden />
        <BottomBar>
          {extra}
          {back && <BackButton back={back} />}
          <HandToggle />
        </BottomBar>
      </footer>
    </div>
  );
}

/** 맨 아래 띠: 화면 폭을 다 쓰고 위에 가는 선 */
export function BottomBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "-mx-4 flex shrink-0 items-center justify-end gap-2 border-t border-[#b2d8c2]/15 bg-[#123a2a]/55 px-4 pb-[max(10px,env(safe-area-inset-bottom))] pt-2.5 lefty:flex-row-reverse",
        className,
      )}
    >
      {children}
    </div>
  );
}

function BackButton({ back }: { back: Back }) {
  const cls =
    "flex h-11 items-center gap-1 panel rounded-full pl-2 pr-3.5 text-sm text-gray-200 transition-transform active:scale-95";
  if (back.href)
    return (
      <Link href={back.href} className={cls}>
        <ChevronLeft size={18} className="text-ball" />
        {back.label}
      </Link>
    );
  return (
    <button type="button" onClick={back.onClick} className={cls}>
      <ChevronLeft size={18} className="text-ball" />
      {back.label}
    </button>
  );
}

/* ── 엄지 독 버튼 ── */
const base =
  "flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-3 text-[15px] font-bold transition-transform active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40";
export const btnPrimary = `${base} gold-fill`;
export const btnSecondary = `${base} panel text-chalk`;
export const btnLight = `${base} bg-chalk text-pitch`;
/** 화면에 하나뿐인 큰 주 버튼 (영상 고르기, 자랑하기) */
export const btnTall =
  "gold-fill flex min-h-[clamp(54px,7.6dvh,66px)] w-full shrink-0 items-center justify-center gap-2.5 rounded-xl px-4 py-2 text-center text-lg font-extrabold tracking-tight transition-transform active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40";

/**
 * 버튼 두 개 한 줄: 주 버튼이 엄지 쪽(오른엄지면 오른쪽).
 * 자식 순서는 [보조, 주] 로 넣는다.
 */
export function DockRow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex w-full gap-2 lefty:flex-row-reverse [&>*:last-child]:flex-[1.6] [&>*]:flex-1", className)}>{children}</div>;
}
