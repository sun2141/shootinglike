import Link from 'next/link';
import { Camera, ChevronRight, Gauge, Trophy, UserRound } from 'lucide-react';
import { HandToggle } from '@/components/thumb/HandToggle';
import AdminChip from '@/components/admin/AdminChip';
import { HomeBest } from './HomeBest';

/**
 * 사용자 화면: 홈 · 측정 고르기(/start: 어디서 찍었나요?) → 구속 측정(/analyze) · 프리킥 측정(/analyze/freekick, 베타) · 리더보드.
 * 관리자 화면(/admin)은 관리자 토큰이 저장된 기기에서만 아래 줄에 '관리자' 버튼으로 보인다 (AdminChip).
 *
 * 화면 자체가 위에서 본 밤 경기장 한 면 (스크롤 없이 한 화면): 위 골대·페널티 박스, 엄지 쪽에 공(주 버튼),
 * 공에서 골대 구석으로 감아 들어가는 주황 선. 오른엄지면 공이 오른쪽, 왼엄지면 왼쪽 (lefty:).
 *
 * 비회원: 앱 소개 + '측정 시작'(/start 에서 구도를 고른다) + 찍는 방법.
 * 회원(member:): 소개와 고르기 화면을 건너뛴다 — 내 최고 기록 + 두 측정으로 바로.
 */

const line = { borderColor: 'rgba(244,241,232,0.3)' };

export default function Home() {
  return (
    <div
      className="kick-ui h-dvh overflow-hidden px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-[max(22px,env(safe-area-inset-top))] text-chalk"
      style={{ background: 'repeating-linear-gradient(180deg, #13261c 0 68px, #162b20 68px 136px)' }}
    >
      {/* 터치라인 */}
      <div className="relative mx-auto flex h-full w-full max-w-[560px] flex-col border-[1.5px] px-3 pb-3" style={line}>
        {/* 위 골대 */}
        <div className="absolute -top-[13px] left-1/2 h-[12px] w-[30%] -translate-x-1/2 border-2 border-b-0 border-chalk" />
        {/* 페널티 박스와 아크, 하프라인 */}
        <div className="absolute left-1/2 top-0 h-[37dvh] w-[84%] -translate-x-1/2 border-[1.5px] border-t-0" style={line} aria-hidden>
          <div className="absolute left-1/2 top-0 h-[9%] w-[52%] -translate-x-1/2 border-[1.5px] border-t-0" style={line} />
          <div className="absolute left-1/2 top-full h-[40px] w-[104px] -translate-x-1/2 rounded-b-full border-[1.5px] border-t-0" style={line} />
        </div>

        {/* 공(엄지 쪽) → 골대 구석으로 감아 들어가는 길 */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible text-ball lefty:-scale-x-100"
        >
          <path d="M80 56 C103 38 101 13 64 0" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none" vectorEffect="non-scaling-stroke" />
        </svg>

        <section className="relative flex h-[37dvh] shrink-0 flex-col items-center justify-center pt-[3dvh] text-center">
          <div className="member:hidden">
            <h1 className="font-num text-[clamp(2.4rem,7.4dvh,4.4rem)] uppercase leading-[1.04]" style={{ letterSpacing: '0.01em' }}>
              How fast
              <br />
              is your
              <br />
              free kick?
            </h1>
          </div>
          <div className="hidden member:block">
            <HomeBest />
          </div>
        </section>

        <p className="mx-auto mt-[56px] shrink-0 break-keep text-center text-[15px] leading-snug text-[#d3dbd4] member:hidden">
          슛 영상 하나로 공 속도를 재요.
          <br />
          장비도 가입도 필요 없어요.
        </p>

        <div className="min-h-0 flex-1" aria-hidden />

        {/* 엄지 쪽: 공(주 버튼) + 보조 버튼 둘 */}
        <div className="relative flex shrink-0 items-center justify-end gap-3 lefty:flex-row-reverse">
          <div className="flex min-w-0 max-w-[200px] flex-1 flex-col gap-2.5">
            <Side href="/start#guide" title="찍는 방법" icon={<Camera size={18} />} className="member:hidden" />
            <Side href="/analyze" title="옆에서 찍은 슛" icon={<Gauge size={18} />} className="hidden member:flex" />
            <Side href="/leaderboard" title="구속 순위" icon={<Trophy size={18} />} />
          </div>
          <Main href="/start" title="측정 시작" className="member:hidden" />
          <Main href="/analyze/freekick" title="프리킥 재기" className="hidden member:flex" />
        </div>

        {/* 엄지 받침: 공(주 버튼) 가운데가 화면 아래에서 40~45% 높이에 오도록 띄운다. 화면이 낮으면 이 자리부터 줄어든다 */}
        <div className="min-h-0 shrink basis-[calc(31dvh-84px)]" aria-hidden />

        <div className="mt-3 flex shrink-0 justify-end gap-2 lefty:flex-row-reverse lefty:justify-start">
          <AdminChip />
          {/* 가입은 선택 — 내 기록(로그인하면 서버에 저장) */}
          <Link href="/me" className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-xs font-bold text-gray-200 transition-transform active:scale-95">
            <UserRound size={15} />
            내 기록
          </Link>
          <HandToggle />
        </div>
      </div>
    </div>
  );
}

function Main({ href, title, className }: { href: string; title: string; className: string }) {
  return (
    <Link
      href={href}
      className={`flex aspect-square h-[clamp(124px,20dvh,168px)] shrink-0 flex-col items-center justify-center gap-1.5 rounded-full bg-ball text-center text-pitch transition-transform active:scale-[0.97] ${className}`}
    >
      <span className="text-[21px] font-extrabold leading-tight tracking-tight">{title}</span>
      <ChevronRight size={24} strokeWidth={2.5} />
    </Link>
  );
}

function Side({ href, title, icon, className = '' }: { href: string; title: string; icon: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={`flex min-h-14 items-center gap-2.5 rounded-2xl bg-[#263d31] px-4 text-[15px] font-bold transition-transform active:scale-[0.97] ${className}`}>
      <span className="shrink-0 text-[#b9c6bd]">{icon}</span>
      <span className="break-keep leading-tight">{title}</span>
    </Link>
  );
}
