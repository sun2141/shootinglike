"use client";

/**
 * 측정 고르기: "어디서 찍은 영상인가요?"
 * 촬영 구도에 따라 측정 화면이 다르다 — 옆에서(구속 측정 /analyze) · 공 뒤 대각선(프리킥 측정 /analyze/freekick).
 * 아직 안 찍었다면 두 구도의 차이와 촬영 요령을 보여 준다.
 */
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { SHOT, ShootingGuide, ShotDiagram, type ShotKind } from "@/components/ShootingGuide";

export default function StartPage() {
  const [guide, setGuide] = useState<ShotKind | null>(null);

  return (
    <div className="min-h-screen flex flex-col px-4 py-6 sm:p-8">
      <header className="w-full max-w-2xl mx-auto mb-6">
        <Link href="/" className="text-gray-400 hover:text-white inline-flex items-center gap-2 transition-colors">
          <ArrowLeft size={20} />
          <span>홈으로</span>
        </Link>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto flex flex-col gap-5">
        <div>
          <h1 className="text-2xl font-bold">어디서 찍은 영상인가요?</h1>
          <p className="mt-1 text-sm text-gray-400 break-keep">찍은 위치에 따라 재는 방법이 달라요. 가장 비슷한 그림을 골라 주세요.</p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {(["side", "rear"] as ShotKind[]).map((k) => (
            <Link
              key={k}
              href={SHOT[k].href}
              className="group flex flex-col gap-3 rounded-2xl border border-white/15 bg-white/5 p-4 transition-colors hover:border-[var(--color-neon-green)] hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-neon-green)]"
            >
              <ShotDiagram kind={k} className="w-full" />
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-lg font-bold">{SHOT[k].title}</div>
                  <div className="text-sm text-gray-400 break-keep">{SHOT[k].sub}</div>
                </div>
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--color-neon-green)] px-3 py-1.5 text-sm font-bold text-black">
                  {SHOT[k].measure}
                  <ChevronRight size={16} />
                </span>
              </div>
            </Link>
          ))}
        </div>

        <section id="guide" className="scroll-mt-4 rounded-2xl border border-white/10 bg-white/5 p-4">
          <h2 className="font-bold">아직 안 찍었어요</h2>
          <p className="mt-1 text-sm text-gray-400 break-keep">어느 쪽으로 찍을지 고르고 요령을 확인하세요.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(["side", "rear"] as ShotKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setGuide((g) => (g === k ? null : k))}
                aria-expanded={guide === k}
                className={`rounded-xl border px-3 py-2.5 text-left text-sm ${guide === k ? "border-[var(--color-neon-green)] bg-white/10" : "border-white/15"}`}
              >
                <span className="block font-bold">{SHOT[k].title}</span>
                <span className="block text-xs text-gray-400 break-keep">{SHOT[k].good}</span>
              </button>
            ))}
          </div>
          {guide && (
            <div className="mt-4 flex flex-col gap-3">
              <ShootingGuide kind={guide} compact />
              <Link href={SHOT[guide].href} className="rounded-xl bg-[var(--color-neon-green)] px-4 py-3 text-center font-bold text-black">
                찍었으면 {SHOT[guide].measure}으로
              </Link>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
