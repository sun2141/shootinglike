import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { unstable_cache } from "next/cache";
import { getPrisma } from "@/lib/prisma";
import { ThumbScreen, btnPrimary } from "@/components/thumb/ThumbScreen";
import { DeckCard, SwipeDeck } from "@/components/thumb/SwipeDeck";
import { chunk } from "@/lib/chunk";

// Server component. 빌드 때 DB 에 붙지 않도록 페이지는 요청마다 그리되,
// 순위 조회 결과는 60초 캐시한다 — 조회 수가 늘어도 DB 조회는 1분에 한 번.
export const dynamic = 'force-dynamic';

/** 한 장에 7명 — 작은 폰(높이 667)에서도 스크롤 없이 들어간다. 20명이면 3장 */
const PER_PAGE = 7;

const loadTop = unstable_cache(
  async () =>
    getPrisma().analysis.findMany({
      take: 20,
      // 구속 순위판이므로 속도가 먼저다. 저장 자체가 중력 검산을 통과한 측정만 들어온다.
      orderBy: [{ estimatedSpeedKmh: 'desc' }, { formScore: 'desc' }],
      include: { user: true },
    }),
  ['leaderboard-top20'],
  { revalidate: 60 },
);

type LeaderboardAnalysis = Prisma.AnalysisGetPayload<{
  include: { user: true };
}>;

export default async function LeaderboardPage() {
  let analyses: LeaderboardAnalysis[] = [];
  try {
    analyses = await loadTop();
  } catch (err) {
    console.error("DB connection error:", err);
    // Ignore error if DB is not connected yet, show empty list
  }
  const pages = chunk(analyses, PER_PAGE);

  return (
    <ThumbScreen
      back={{ label: "홈", href: "/" }}
      top={
        <>
          <h1 className="text-[26px] font-bold leading-tight">구속 순위</h1>
          <p className="mt-1 text-sm text-gray-400">중력 검산을 통과한 측정만 올라가요.</p>
        </>
      }
      dock={
        <Link href="/start" className={btnPrimary}>
          내 구속 재러 가기 <ChevronRight size={18} />
        </Link>
      }
    >
      {pages.length ? (
        <SwipeDeck labels={pages.map((p, i) => `${i * PER_PAGE + 1}–${i * PER_PAGE + p.length}위`)}>
          {pages.map((page, pi) => (
            <DeckCard key={pi} className="gap-0 p-0">
              <ol className="flex h-full flex-col divide-y divide-white/[0.07]">
                {page.map((a, j) => {
                  const i = pi * PER_PAGE + j + 1;
                  return (
                    <li key={a.id} className="flex min-h-0 flex-1 items-center gap-3 px-5">
                      <span
                        className={`w-7 shrink-0 font-num text-xl tabular-nums ${i === 1 ? 'text-ball' : i <= 3 ? 'text-chalk' : 'text-gray-500'}`}
                      >
                        {i}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{a.user?.nickname || '이름 없음'}</span>
                      <span className="shrink-0 text-xs tabular-nums text-gray-400">자세 {a.formScore}</span>
                      <span className="w-[5.2rem] shrink-0 text-right text-[17px] font-bold tabular-nums">
                        {a.estimatedSpeedKmh} <span className="text-xs font-normal text-gray-400">km/h</span>
                      </span>
                    </li>
                  );
                })}
                {/* 마지막 장이 덜 찼어도 줄 높이를 같게 */}
                {Array.from({ length: PER_PAGE - page.length }, (_, k) => (
                  <li key={`e${k}`} className="flex-1" aria-hidden />
                ))}
              </ol>
            </DeckCard>
          ))}
        </SwipeDeck>
      ) : (
        <DeckCard className="items-center justify-center text-center text-gray-400">아직 기록이 없습니다. 첫 기록을 남겨보세요.</DeckCard>
      )}
    </ThumbScreen>
  );
}
