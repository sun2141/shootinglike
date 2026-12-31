import Link from 'next/link';
import { Camera, ChevronRight, CircleGauge, Gauge, Trophy, UserRound } from 'lucide-react';
import { HandToggle } from '@/components/thumb/HandToggle';
import { BottomBar } from '@/components/thumb/ThumbScreen';
import { HeroPitch } from '@/components/HeroPitch';
import AdminChip from '@/components/admin/AdminChip';
import { HomeBest } from './HomeBest';

/**
 * 사용자 화면: 홈 · 측정 고르기(/start: 어디서 찍었나요?) → 구속 측정(/analyze) · 프리킥 측정(/analyze/freekick, 베타) · 리더보드.
 * 관리자 화면(/admin)은 관리자 토큰이 저장된 기기에서만 아래 줄에 '관리자' 버튼으로 보인다 (AdminChip).
 *
 * 위에서부터 제목, 경기장 그림(HeroPitch), 엄지 쪽에 금색 둥근 주 버튼과 보조 버튼 둘, 맨 아래 띠. 스크롤 없이 한 화면.
 *
 * 비회원: 앱 소개 + '측정 시작'(/start 에서 구도를 고른다) + 찍는 방법.
 * 회원(member:): 소개와 고르기 화면을 건너뛴다 — 내 최고 기록 + 두 측정으로 바로.
 */
export default function Home() {
  return (
    <div className="kick-ui night flex h-dvh justify-center overflow-hidden text-chalk">
      <div className="relative flex h-full w-full max-w-xl flex-col overflow-hidden px-4 pt-[max(18px,env(safe-area-inset-top))]">
        <section className="relative z-10 flex shrink-0 flex-col items-center pt-[1.5dvh] text-center">
          <p className="flex items-center gap-1.5 rounded-full border border-ball/35 bg-ball/10 px-3.5 py-1.5 text-[13px] font-medium text-[#f3dfa4]">
            <CircleGauge size={15} className="text-ball" />
            중력으로 측정하는 프리킥
          </p>
          <div className="mt-[1.8dvh] member:hidden">
            <h1 className="gold-text font-num text-[clamp(2.5rem,8.2dvh,4.8rem)] uppercase leading-[1.09]" style={{ letterSpacing: '0.005em' }}>
              How fast
              <br />
              is your
              <br />
              freekick?
            </h1>
            <p className="mt-[1dvh] break-keep text-sm leading-snug text-gray-300">
              슛 영상 하나로 공 속도를 재요.
              <br />
              장비도 가입도 필요 없어요.
            </p>
          </div>
          <div className="mt-[2.4dvh] hidden member:block">
            <HomeBest />
          </div>
        </section>

        <div className="relative -mx-4 min-h-0 flex-1 lefty:-scale-x-100">
          <HeroPitch className="absolute inset-0 h-full w-full overflow-visible" />
        </div>

        {/* 엄지 쪽: 공(주 버튼) + 보조 버튼 둘 */}
        <div className="relative z-10 flex shrink-0 items-center justify-end gap-4 lefty:flex-row-reverse">
          <div className="flex min-w-0 max-w-[220px] flex-1 flex-col gap-3">
            <Side href="/start#guide" title="찍는 방법" icon={<Camera size={19} />} className="member:hidden" />
            <Side href="/analyze" title="옆에서 찍은 슛" icon={<Gauge size={19} />} className="hidden member:flex" />
            <Side href="/leaderboard" title="리더보드" icon={<Trophy size={19} />} />
          </div>
          <Main href="/start" title="측정 시작" className="member:hidden" />
          <Main href="/analyze/freekick" title="프리킥 재기" className="hidden member:flex" />
        </div>

        <div className="h-[clamp(14px,6dvh,64px)] shrink-0" aria-hidden />

        <BottomBar>
          <AdminChip />
          {/* 가입은 선택 — 내 기록(로그인하면 서버에 저장) */}
          <Link href="/me" className="panel flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold text-gray-200 transition-transform active:scale-95">
            <UserRound size={15} className="text-ball" />
            내 기록
          </Link>
          <HandToggle />
        </BottomBar>
      </div>
    </div>
  );
}

function Main({ href, title, className }: { href: string; title: string; className: string }) {
  return (
    <Link
      href={href}
      className={`gold-fill flex aspect-square h-[clamp(118px,18.5dvh,160px)] shrink-0 flex-col items-center justify-center gap-1 rounded-full text-center transition-transform active:scale-[0.97] ${className}`}
    >
      <span className="text-[21px] font-extrabold leading-tight tracking-tight">{title}</span>
      <ChevronRight size={26} strokeWidth={2.2} />
    </Link>
  );
}

function Side({ href, title, icon, className = '' }: { href: string; title: string; icon: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={`panel flex min-h-[52px] items-center gap-2.5 rounded-2xl px-4 text-base font-bold transition-transform active:scale-[0.97] ${className}`}>
      <span className="shrink-0 text-ball">{icon}</span>
      <span className="break-keep leading-tight">{title}</span>
    </Link>
  );
}
