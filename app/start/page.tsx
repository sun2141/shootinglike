"use client";

/**
 * 측정 고르기: "어디서 찍은 영상인가요?" — 스크롤 없는 한 화면, 고르는 버튼은 엄지 구석.
 * 촬영 구도에 따라 측정 화면이 다르다 — 옆에서(구속 측정 /analyze) · 공 뒤 대각선(프리킥 측정 /analyze/freekick).
 * '아직 안 찍었어요'(또는 /start#guide 로 들어오면): 두 구도의 그림·요령을 좌우로 넘겨 본다.
 */
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { SHOT, ShootingGuide, ShotDiagram, type ShotKind } from "@/components/ShootingGuide";
import { ThumbScreen, btnPrimary, btnSecondary } from "@/components/thumb/ThumbScreen";
import { DeckCard, SwipeDeck } from "@/components/thumb/SwipeDeck";

const KINDS: ShotKind[] = ["side", "rear"];

const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

export default function StartPage() {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  const [chosen, setChosen] = useState<"choose" | "guide" | null>(null);
  const mode = chosen ?? (hash === "#guide" ? "guide" : "choose");
  const [guideIdx, setGuideIdx] = useState(0);
  const guideKind = KINDS[guideIdx] ?? "side";

  if (mode === "guide")
    return (
      <ThumbScreen
        back={{ label: "고르기로", onClick: () => setChosen("choose") }}
        top={
          <div key="g" className="diag-in">
            <h1 className="text-2xl font-bold">이렇게 찍어 주세요</h1>
            <p className="mt-1 break-keep text-sm text-gray-400">옆으로 넘겨 두 구도를 비교해 보세요.</p>
          </div>
        }
        dock={
          <Link href={SHOT[guideKind].href} className={btnPrimary}>
            찍었으면 {SHOT[guideKind].measure}으로 <ChevronRight size={18} />
          </Link>
        }
      >
        <SwipeDeck labels={KINDS.map((k) => SHOT[k].title)} onIndex={setGuideIdx}>
          {KINDS.map((k) => (
            <DeckCard key={k} className="gap-2 p-3">
              <div className="shrink-0">
                <div className="text-base font-bold">{SHOT[k].title}</div>
                <div className="break-keep text-xs text-gray-400">{SHOT[k].good}</div>
              </div>
              <div className="min-h-0 flex-1">
                <ShootingGuide kind={k} fit />
              </div>
            </DeckCard>
          ))}
        </SwipeDeck>
      </ThumbScreen>
    );

  return (
    <ThumbScreen
      back={{ label: "홈", href: "/" }}
      top={
        <div key="c" className="diag-in">
          <h1 className="text-2xl font-bold">어디서 찍은 영상인가요?</h1>
          <p className="mt-1 break-keep text-sm text-gray-400">찍은 위치에 따라 재는 방법이 달라요.</p>
        </div>
      }
      dock={
        <>
          {KINDS.map((k) => (
            <Link key={k} href={SHOT[k].href} className={`${btnPrimary} justify-between`}>
              <span className="text-left leading-tight">
                {SHOT[k].title}
                <span className="block text-xs font-medium opacity-70">{SHOT[k].measure}</span>
              </span>
              <ChevronRight size={20} />
            </Link>
          ))}
          <button type="button" onClick={() => setChosen("guide")} className={btnSecondary}>
            아직 안 찍었어요 · 찍는 방법
          </button>
        </>
      }
    >
      {/* 두 구도 그림 — 그림을 눌러도 고를 수 있다 */}
      <div className="grid min-h-0 flex-1 grid-cols-2 content-center gap-3">
        {KINDS.map((k) => (
          <Link
            key={k}
            href={SHOT[k].href}
            className="flex min-h-0 flex-col gap-2 rounded-2xl border border-white/15 bg-white/5 p-2.5 transition-colors active:border-[var(--color-neon-green)]"
          >
            <ShotDiagram kind={k} className="w-full" />
            <div className="px-0.5">
              <div className="text-[15px] font-bold leading-tight">{SHOT[k].title}</div>
              <div className="mt-0.5 break-keep text-[11px] leading-snug text-gray-400">{SHOT[k].sub}</div>
            </div>
          </Link>
        ))}
      </div>
    </ThumbScreen>
  );
}
