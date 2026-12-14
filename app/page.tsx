import Link from 'next/link';
import { Anton } from 'next/font/google';
import { Camera, ChevronRight, Trophy, UserRound } from 'lucide-react';
import { HandToggle } from '@/components/thumb/HandToggle';
import { AdminShortcut } from '@/components/AdminShortcut';

/**
 * 사용자 화면: 홈 · 측정 고르기(/start: 어디서 찍었나요?) → 구속 측정(/analyze) · 프리킥 측정(/analyze/freekick, 베타) · 리더보드.
 * 관리자 화면(/admin)은 관리자 토큰을 저장한 기기에서만 '관리' 버튼으로 보인다 (components/AdminShortcut).
 *
 * 화면 자체가 위에서 본 경기장 한 면 (스크롤 없이 한 화면):
 * 위 골대·페널티 박스에 제목, 엄지 쪽 아래 구석에 공(주 버튼) — 공에서 골대로 휘는 점선이 대각선 프리킥.
 * 오른엄지면 공이 오른쪽 아래, 왼엄지면 왼쪽 아래 (lefty:). 선은 모두 실제 요소의 테두리라 그림 파일이 필요 없다.
 * 공통 촬영 요령은 '찍는 방법'(/start#guide) 에 그림과 함께 있다.
 */

const display = Anton({ weight: '400', subsets: ['latin'], display: 'swap' });

const INK = '#0E3A1C'; // 진한 잔디색 — 글자·그림자 공통
const CHALK = 'rgba(255,255,255,0.92)'; // 분필선

const line = { borderColor: CHALK };

export default function Home() {
  return (
    <div
      className="h-dvh overflow-hidden px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-[max(22px,env(safe-area-inset-top))]"
      style={{
        color: INK,
        background: 'repeating-linear-gradient(180deg, #5CBB66 0 68px, #53B05D 68px 136px)',
      }}
    >
      {/* 터치라인 */}
      <div className="relative mx-auto flex h-full w-full max-w-[560px] flex-col rounded-[4px] border-2 px-3 pb-3" style={line}>
        <Corners />
        {/* 위 골대 */}
        <div className="absolute -top-[12px] left-1/2 h-[12px] w-[26%] -translate-x-1/2 border-2 border-b-0" style={line} />

        {/* 공(엄지 구석) → 골대: 대각선 프리킥 길 */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full lefty:-scale-x-100"
        >
          <path d="M80 80 Q70 34 52 2" stroke="#fff" strokeOpacity="0.55" strokeWidth="2.5" strokeDasharray="7 8" fill="none" vectorEffect="non-scaling-stroke" />
        </svg>

        {/* 위 페널티 박스: 제목 */}
        <section className="relative mx-auto w-[86%] shrink-0 border-2 border-t-0 px-3 pb-5 text-center" style={line}>
          <div className="mx-auto w-[56%] border-2 border-t-0 py-1.5" style={line}>
            <span className="text-[12px] font-semibold tracking-tight">중력으로 측정하는 프리킥</span>
          </div>
          <h1
            className={`${display.className} mt-3 text-[clamp(2rem,7dvh,4.4rem)] leading-[0.95] tracking-wide text-white`}
            style={{ textShadow: `3px 4px 0 ${INK}` }}
          >
            HOW FAST
            <br />
            YOUR
            <br />
            FREEKICK
          </h1>
          {/* 페널티 아크 */}
          <div className="absolute left-1/2 top-full h-[44px] w-[104px] -translate-x-1/2 rounded-b-full border-2 border-t-0" style={line} />
        </section>

        <p className="mx-auto mt-[52px] shrink-0 break-keep text-center text-[14px] font-medium leading-snug">
          영상 하나로 공 속도를 잽니다. 장비는 필요 없어요.
          <br />
          검산을 통과한 값만, 안 되면 이유를 알려드려요.
        </p>

        {/* 하프라인 + 센터서클 (장식) */}
        <div className="relative min-h-0 flex-1" aria-hidden>
          <div className="absolute inset-x-[-14px] top-1/2 h-[2px] -translate-y-1/2" style={{ background: CHALK }} />
          <div
            className="absolute left-1/2 top-1/2 aspect-square h-[min(78%,190px)] -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
            style={line}
          />
          <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: CHALK }} />
        </div>

        {/* 엄지 구석: 공(주 버튼) + 보조 버튼 둘 */}
        <div className="relative flex shrink-0 items-end justify-end gap-3 lefty:flex-row-reverse">
          <div className="flex w-[46%] max-w-[200px] flex-col gap-2.5">
            <KitButton href="/start#guide" bg="#FFE15A" title="찍는 방법" sub="옆 · 뒤 대각선" icon={<Camera size={16} />} />
            <KitButton href="/leaderboard" bg="#A9E4FF" title="리더보드" sub="구속 순위" icon={<Trophy size={16} />} />
          </div>
          <Link
            href="/start"
            className="relative flex aspect-square h-[clamp(124px,22dvh,172px)] shrink-0 flex-col items-center justify-center rounded-full border-2 bg-white text-center transition-transform active:translate-y-[3px] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-white"
            style={{ borderColor: INK, boxShadow: `0 6px 0 ${INK}` }}
          >
            <span className="text-[20px] font-extrabold leading-tight">측정 시작</span>
            <span className="mt-0.5 text-[11px] opacity-70">슛 영상 하나면 돼요</span>
            <span className="mt-2 flex h-8 w-8 items-center justify-center rounded-full text-white" style={{ background: INK }}>
              <ChevronRight size={18} />
            </span>
          </Link>
        </div>

        {/* 엄지 받침: 공(주 버튼) 가운데가 화면 아래에서 40~45% 높이에 오도록 띄운다. 화면이 낮으면 이 자리부터 줄어든다 */}
        <div className="min-h-0 shrink basis-[calc(31dvh-84px)]" aria-hidden />

        <div className="mt-3 flex shrink-0 justify-end gap-2 lefty:flex-row-reverse lefty:justify-start">
          {/* 가입은 선택 — 내 기록(로그인하면 서버에 저장) */}
          <Link
            href="/me"
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-[#0E3A1C]/40 bg-white/70 px-3 text-xs font-bold transition-transform active:scale-95"
          >
            <UserRound size={15} />
            내 기록
          </Link>
          {/* 관리자 토큰을 저장한 기기에서만 보임 */}
          <AdminShortcut />
          <HandToggle tone="pitch" />
        </div>
      </div>
    </div>
  );
}

/** 보조 버튼: 주 버튼과 같은 테두리·글자색·그림자, 색만 다르게 */
function KitButton({ href, bg, title, sub, icon }: { href: string; bg: string; title: string; sub: string; icon?: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="flex flex-col items-start gap-0.5 rounded-2xl border-2 px-3.5 py-2.5 text-left transition-transform active:translate-y-[3px] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-white"
      style={{ background: bg, borderColor: INK, boxShadow: `0 5px 0 ${INK}` }}
    >
      <span className="flex items-center gap-1.5 text-[15px] font-extrabold">
        {icon}
        {title}
      </span>
      <span className="text-xs opacity-75">{sub}</span>
    </Link>
  );
}

/** 코너 아크 네 개 */
function Corners() {
  const c = 'absolute h-4 w-4 border-2';
  return (
    <>
      <span className={`${c} -left-[2px] -top-[2px] rounded-br-full border-l-0 border-t-0`} style={line} />
      <span className={`${c} -right-[2px] -top-[2px] rounded-bl-full border-r-0 border-t-0`} style={line} />
      <span className={`${c} -bottom-[2px] -left-[2px] rounded-tr-full border-b-0 border-l-0`} style={line} />
      <span className={`${c} -bottom-[2px] -right-[2px] rounded-tl-full border-b-0 border-r-0`} style={line} />
    </>
  );
}
