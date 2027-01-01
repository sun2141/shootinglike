/**
 * 한손 화면 틀 — 스크롤 없이 한 화면(100dvh).
 *   위(top) 제목·안내 + children(보는 것), dock(누르는 것), below(읽는 것·보조), 맨 아래 띠: 뒤로 · 손 바꾸기.
 * dock 은 화면 중간 바로 아래(위에서 52%)에서 시작한다 — 야외에서 한 손으로 쥔 채 엄지가 편하게 닿는 높이.
 * 요령·목록처럼 긴 내용은 children 에 몰지 말고 below 에 나눠 넣는다. below 가 길면 위쪽이 줄어든다.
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
  below,
  upper = "mid",
  back,
  extra,
  className,
}: {
  top?: React.ReactNode;
  children?: React.ReactNode;
  dock?: React.ReactNode;
  /** dock 과 맨 아래 띠 사이에 놓는 것 */
  below?: React.ReactNode;
  /** 위쪽 높이: mid 기본 · high 는 dock 줄이 여럿일 때 더 위에서 시작 · full 은 남는 높이를 다 씀 (세로 영상 점 찍기, 카메라) */
  upper?: "mid" | "high" | "full";
  back?: Back;
  /** 맨 아래 줄 안쪽에 붙는 작은 보조 동작 */
  extra?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "kick-ui relative mx-auto grid night h-dvh w-full max-w-xl grid-cols-[minmax(0,1fr)] overflow-hidden px-4 pt-[max(14px,env(safe-area-inset-top))]",
        upper === "full" || !dock
          ? "grid-rows-[minmax(0,1fr)_auto_auto_auto]"
          : upper === "high"
            ? "grid-rows-[minmax(0,45dvh)_auto_1fr_auto] short:grid-rows-[minmax(0,50dvh)_auto_1fr_auto]"
            : "grid-rows-[minmax(0,50dvh)_auto_1fr_auto]",
        className,
      )}
    >
      <div className="relative z-10 flex min-h-0 flex-col">
        {top && <header className="relative z-10 flex shrink-0 flex-col items-start pb-3 text-left lefty:items-end lefty:text-right">{top}</header>}
        <main className="relative flex min-h-0 flex-1 flex-col">{children}</main>
      </div>
      <div className="relative z-10 flex w-full flex-col gap-2.5 pt-3">{dock}</div>
      <div className="relative z-20 flex flex-col py-2.5">{below}</div>
      <BottomBar className="relative z-10">
        {extra}
        {back && <BackButton back={back} />}
        <HandToggle />
      </BottomBar>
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
