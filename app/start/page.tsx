"use client";

/**
 * 측정 고르기: "어디서 찍은 영상인가요?" — 스크롤 없는 한 화면, 고르는 버튼은 엄지 구석.
 * 촬영 구도에 따라 측정 화면이 다르다 — 옆에서(구속 측정 /analyze) · 공 뒤 대각선(프리킥 측정 /analyze/freekick).
 * '아직 안 찍었어요'(또는 /start#guide 로 들어오면): 두 구도의 그림·요령을 좌우로 넘겨 본다.
 */
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { SHOT, ShotDiagram, ShotTips, type ShotKind } from "@/components/ShootingGuide";
import { RearGuideDiagram } from "@/components/RearGuideDiagram";
import { ThumbScreen, btnLight, btnTall } from "@/components/thumb/ThumbScreen";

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

  // 찍는 방법: 구속·프리킥 측정 첫 화면과 같은 틀 — 위 구도 그림, 아래 2단(요령 세로 배열 + 긴 버튼)
  if (mode === "guide")
    return (
      <ThumbScreen
        back={{ label: "고르기로", onClick: () => setChosen("choose") }}
        top={
          <div key={`g-${guideKind}`} className="diag-in">
            <h1 className="text-[26px] font-bold leading-tight">이렇게 찍어 주세요</h1>
            <p className="mt-1 break-keep text-sm text-gray-400">
              <strong className="text-white">{SHOT[guideKind].title}</strong> · {SHOT[guideKind].good}
            </p>
          </div>
        }
        side={<ShotTips kind={guideKind} />}
        dock={
          <>
            <Link href={SHOT[guideKind].href} className={btnTall}>
              <span className="leading-tight">
                찍었으면
                <br />
                {SHOT[guideKind].measure}
              </span>
              <ChevronRight size={24} />
            </Link>
            {/* 두 구도 바꿔 보기 — 엄지 쪽 단 안 */}
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white/[0.06] p-1" role="tablist">
              {KINDS.map((k, i) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={guideIdx === i}
                  onClick={() => setGuideIdx(i)}
                  className={`min-h-10 rounded-xl px-1 text-xs leading-tight ${guideIdx === i ? "bg-chalk font-bold text-pitch" : "text-gray-300"}`}
                >
                  {k === "side" ? "옆에서" : "대각선"}
                </button>
              ))}
            </div>
          </>
        }
      >
        <div key={`gm-${guideKind}`} className="diag-in flex min-h-0 flex-1 items-center justify-center">
          {guideKind === "rear" ? <RearGuideDiagram /> : <ShotDiagram kind={guideKind} className="h-full max-h-[220px] w-full" />}
        </div>
      </ThumbScreen>
    );

  return (
    <ThumbScreen
      back={{ label: "홈", href: "/" }}
      top={
        <div key="c" className="diag-in">
          <h1 className="text-[26px] font-bold leading-tight">어디서 찍은 영상인가요?</h1>
          <p className="mt-1 break-keep text-sm text-gray-400">찍은 위치에 따라 재는 방법이 달라요.</p>
        </div>
      }
      dock={
        <>
          {KINDS.map((k) => (
            <Link key={k} href={SHOT[k].href} className={`${btnLight} !justify-between px-5`}>
              <span className="text-left leading-tight">
                {SHOT[k].title}
                <span className="block text-xs font-medium opacity-70">{SHOT[k].measure}</span>
              </span>
              <ChevronRight size={20} />
            </Link>
          ))}
          <button type="button" onClick={() => setChosen("guide")} className="flex min-h-12 items-center justify-center text-[15px] text-gray-300 underline underline-offset-4">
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
            className="flex min-h-0 flex-col gap-2.5 transition-opacity active:opacity-70"
          >
            <ShotDiagram kind={k} className="w-full" />
            <div className="px-0.5">
              <div className="text-[15px] font-bold leading-tight">{SHOT[k].title}</div>
              <div className="mt-0.5 break-keep text-[13px] leading-snug text-gray-400">{SHOT[k].sub}</div>
            </div>
          </Link>
        ))}
      </div>
    </ThumbScreen>
  );
}
