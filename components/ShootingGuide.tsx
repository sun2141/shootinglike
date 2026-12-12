import { useId } from "react";

/**
 * 촬영 구도 안내 (측정 고르기 화면 · 구속 측정 · 프리킥 측정 공용).
 *
 * 두 구도:
 *   side — 공이 날아가는 방향과 직각으로 '옆에서' (구속 측정 /analyze)
 *   rear — 공 뒤 대각선에서 골대가 보이게 (프리킥 측정 /analyze/freekick)
 * 그림은 위에서 내려다본 배치(폰 위치 · 공 · 공이 가는 방향 · 골대)라 글을 읽지 않아도 어디 서야 하는지 보이게 한다.
 */
export type ShotKind = "side" | "rear";

export const SHOT = {
  side: {
    title: "옆에서",
    sub: "공이 날아가는 방향과 직각으로",
    href: "/analyze",
    measure: "구속 측정",
    good: "연습할 때 가장 정확해요. 골대가 없어도 됩니다.",
  },
  rear: {
    title: "공 뒤 대각선에서",
    sub: "골대가 보이게, 차는 사람 뒤쪽에서",
    href: "/analyze/freekick",
    measure: "프리킥 측정",
    good: "실제 프리킥 장면에 맞아요. 골대 기둥 하나는 땅부터 꼭대기까지 보여야 해요.",
  },
} as const;

export const SHOT_TIPS: Record<ShotKind, { title: string; text: string }[]> = {
  side: [
    { title: "옆에서 직각으로", text: "공이 지나가는 길 옆 5~10 m. 앞이나 뒤에서 찍으면 잴 수 없어요" },
    { title: "폰을 세워 고정", text: "삼각대나 물건에 기대 두세요. 공을 따라 돌리지 않기" },
    { title: "60fps 켜기", text: "카메라 설정에서 60fps. 30fps 는 빠른 슛이 끊겨 보여요" },
    { title: "킥 앞뒤 2~3초만", text: "길면 엉뚱한 장면을 킥으로 볼 수 있어요" },
  ],
  rear: [
    { title: "골대가 보이게", text: "골대 전체가 가장 좋고, 적어도 기둥 하나(땅~꼭대기)와 크로스바 일부" },
    { title: "폰을 세워 고정", text: "삼각대나 물건에 기대 두세요. 공을 따라 돌리지 않기" },
    { title: "기본 카메라(1×), 가로로", text: "줌이나 0.5× 광각은 쓰지 않기. 60fps 가 있으면 켜기" },
    { title: "킥 2초 전부터", text: "공이 골대에 닿을 때까지 찍어 주세요" },
  ],
};

export type KickFoot = "right" | "left";

/** 축구공 무늬 — 가운데 검은 오각형 + 테두리에 걸친 오각형 다섯 개 (원으로 잘라 냄) */
function SoccerBall({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const id = `ball-${useId().replace(/:/g, "")}`;
  const pent = (x: number, y: number, rr: number, rot: number) =>
    Array.from({ length: 5 }, (_, i) => {
      const a = ((rot + 72 * i) * Math.PI) / 180;
      return `${(x + rr * Math.sin(a)).toFixed(2)},${(y - rr * Math.cos(a)).toFixed(2)}`;
    }).join(" ");
  return (
    <g>
      <clipPath id={id}>
        <circle cx={cx} cy={cy} r={r} />
      </clipPath>
      <circle cx={cx} cy={cy} r={r} fill="#fff" />
      <g clipPath={`url(#${id})`} fill="#111">
        <polygon points={pent(cx, cy, 0.36 * r, 0)} />
        {[0, 1, 2, 3, 4].map((i) => {
          const a = ((36 + 72 * i) * Math.PI) / 180;
          return <polygon key={i} points={pent(cx + r * Math.sin(a), cy - r * Math.cos(a), 0.36 * r, 180 + 72 * i)} />;
        })}
      </g>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#111" strokeWidth="0.6" />
    </g>
  );
}

/**
 * 위에서 내려다본 촬영 배치 그림.
 * foot (rear 만): 차는 사람이 어느 발잡이인지.
 *   right — 오른발잡이는 공 왼쪽 뒤에서 달려온다 → 폰은 공 오른쪽 뒤 (차는 사람 반대쪽)
 *   left  — 거울처럼 뒤집어, 왼발잡이는 공 오른쪽 뒤에서 → 폰은 공 왼쪽 뒤
 * 달려오는 사람이 폰과 공 사이를 지나가면 찬 순간 공이 가려지므로 폰은 늘 반대쪽에 둔다.
 * 분석 코드는 방향을 가정하지 않아 어느 쪽이든 잴 수 있다.
 * 폰 화각(옅은 부채꼴)은 골대·공·차는 사람을 모두 담는다 — 1× 가로 화각 약 58°.
 */
export function ShotDiagram({ kind, foot = "right", className = "" }: { kind: ShotKind; foot?: KickFoot; className?: string }) {
  const clip = `rear-${useId().replace(/:/g, "")}`;
  const grass = "#123a1e";
  const line = "rgba(255,255,255,0.55)";
  const path = "var(--color-neon-green)";
  const phone = "var(--color-neon-blue)";
  const body = "#FFB020";
  const kickFoot = "#FFD400";
  if (kind === "side")
    return (
      <svg viewBox="0 0 200 120" className={className} role="img" aria-label="공이 가는 길 옆에서 직각으로 찍는 배치">
        <rect x="0" y="0" width="200" height="120" rx="10" fill={grass} />
        {/* 공이 왼쪽에서 오른쪽으로, 폰은 아래에서 직각으로 본다 */}
        <SoccerBall cx={30} cy={48} r={6.5} />
        <path d="M42 48 H168" stroke={path} strokeWidth="3" strokeDasharray="7 5" fill="none" />
        <path d="M168 40 L182 48 L168 56 Z" fill={path} />
        <path d="M100 98 L52 58 M100 98 L148 58" stroke={phone} strokeOpacity="0.5" strokeWidth="1.5" fill="none" />
        <rect x="92" y="96" width="16" height="10" rx="2" fill={phone} />
        <path d="M100 90 V66" stroke={phone} strokeWidth="2" />
        <path d="M95 70 L100 62 L105 70" stroke={phone} strokeWidth="2" fill="none" />
        <text x="112" y="86" fill={line} fontSize="10">90°</text>
      </svg>
    );
  // 오른발잡이 기준 좌표. 왼발잡이는 그림(g)을 좌우로 뒤집고, 글자는 뒤집히지 않게 x 만 옮긴다.
  const m = foot === "left";
  const X = (x: number) => (m ? 200 - x : x);
  const anchor = (a: "start" | "end") => (m ? (a === "start" ? "end" : "start") : a);
  const [kick, plant] = m ? ["왼발", "오른발"] : ["오른발", "왼발"];
  // 폰(160,126) 에서 -70° ~ -12° (세로 기준) 로 뻗는 화각
  const ray = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(160 + 400 * Math.sin(a)).toFixed(1)},${(126 - 400 * Math.cos(a)).toFixed(1)}`;
  };
  return (
    <svg
      viewBox="0 0 200 140"
      className={className}
      role="img"
      aria-label={
        m
          ? "왼발잡이: 차는 사람은 공 오른쪽 뒤에서 달려와 왼발로 차고, 폰은 공 왼쪽 뒤 대각선에서 골대·공·차는 사람을 함께 찍는 배치"
          : "오른발잡이: 차는 사람은 공 왼쪽 뒤에서 달려와 오른발로 차고, 폰은 공 오른쪽 뒤 대각선에서 골대·공·차는 사람을 함께 찍는 배치"
      }
    >
      <clipPath id={clip}>
        <rect width="200" height="140" rx="10" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="200" height="140" fill={grass} />
        <g transform={m ? "translate(200 0) scale(-1 1)" : undefined}>
          {/* 폰이 찍는 범위 */}
          <polygon points={`160,126 ${ray(-70)} ${ray(-12)}`} fill={phone} fillOpacity="0.13" />
          <path d={`M160 126 L${ray(-70)} M160 126 L${ray(-12)}`} stroke={phone} strokeOpacity="0.6" strokeWidth="1.2" strokeDasharray="4 3" fill="none" />
          {/* 골라인 · 골대 */}
          <path d="M30 14 H170" stroke={line} strokeWidth="1.5" />
          <rect x="80" y="8" width="40" height="7" fill="none" stroke="#fff" strokeWidth="3" />
          {/* 차는 사람: 공 왼쪽 뒤에서 달려와(점선) 왼발을 공 옆에 딛고 오른발로 찬다 — 위에서 본 어깨·머리·두 발 */}
          <path d="M66 138 L104 104" stroke={body} strokeOpacity="0.7" strokeWidth="2" strokeDasharray="3 3" fill="none" />
          <g transform="translate(114 92) scale(1.25) translate(-114 -92)">
            <ellipse cx="112" cy="97" rx="9" ry="4.5" fill={body} transform="rotate(46 112 97)" />
            <circle cx="112" cy="97" r="3.6" fill="#3a2600" />
            <ellipse cx="116" cy="87" rx="4.2" ry="2.3" fill={body} stroke="#3a2600" strokeWidth="0.6" transform="rotate(-44 116 87)" />
            <ellipse cx="121" cy="95" rx="4.2" ry="2.3" fill={kickFoot} stroke="#3a2600" strokeWidth="0.6" transform="rotate(-44 121 95)" />
          </g>
          <path d="M127 95 Q130 92 129.4 88.6" stroke={kickFoot} strokeWidth="1.4" fill="none" />
          <path d="M127.2 89 L129.4 86.2 L131.4 89.6 Z" fill={kickFoot} />
          {/* 공과 날아가는 길 */}
          <SoccerBall cx={129} cy={80} r={6.5} />
          <path d="M125 72 Q113 46 102 24" stroke={path} strokeWidth="3" strokeDasharray="7 5" fill="none" />
          <path d="M95 28 L100 15 L107 27 Z" fill={path} />
          {/* 폰 */}
          <rect x="152" y="121" width="16" height="10" rx="2" fill={phone} transform="rotate(-48 160 126)" />
        </g>
      </g>
      <g fontSize="7.5">
        <text x={X(76)} y="15" textAnchor={anchor("end")} fill="rgba(255,255,255,0.7)">골대</text>
        <text x={X(144)} y="136" textAnchor={anchor("end")} fill={phone} fontWeight="bold">폰</text>
        <text x={X(128)} y="106" textAnchor={anchor("start")} fill={kickFoot} fontWeight="bold">{kick}로 킥</text>
        <text x={X(109)} y="85" textAnchor={anchor("end")} fill={body}>{plant}</text>
      </g>
    </svg>
  );
}

/**
 * 요령 네 가지를 세로로 — 측정 화면 아래 2단 배치의 엄지 반대편 단.
 * 블럭들이 단 높이를 나눠 채운다.
 */
/** 좁은 세로 단에 들어가게 줄인 요령 (내용은 SHOT_TIPS 와 같다) */
const SHOT_TIPS_SHORT: Record<ShotKind, { title: string; text: string }[]> = {
  side: [
    { title: "옆에서 직각으로", text: "공 길 옆 5~10 m. 앞·뒤에서 찍으면 못 재요" },
    { title: "폰을 세워 고정", text: "삼각대나 물건에 기대 두고, 공을 따라 돌리지 않기" },
    { title: "60fps 켜기", text: "카메라 설정에서 켜기. 고르면 fps 를 알려 드려요" },
    { title: "킥 앞뒤 2~3초만", text: "길면 엉뚱한 장면을 킥으로 볼 수 있어요" },
  ],
  rear: [
    { title: "골대가 보이게", text: "전체가 가장 좋고, 적어도 기둥 하나(땅~꼭대기)" },
    { title: "폰을 세워 고정", text: "삼각대나 물건에 기대 두고, 공을 따라 돌리지 않기" },
    { title: "1× · 가로 · 60fps", text: "줌·0.5× 광각은 쓰지 않기. 고르면 fps 를 알려 드려요" },
    { title: "킥 2초 전부터", text: "공이 골대에 닿을 때까지 찍어 주세요" },
  ],
};

export function ShotTips({ kind }: { kind: ShotKind }) {
  return (
    <ul className="flex h-full min-h-0 flex-col gap-1.5">
      {SHOT_TIPS_SHORT[kind].map((t, i) => (
        <li key={t.title} className="flex min-h-0 flex-1 items-center gap-2 overflow-hidden rounded-xl border border-white/10 bg-black/20 px-2.5 py-1.5">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center self-start rounded-full bg-white/10 text-[11px] font-bold text-white">{i + 1}</span>
          <span className="min-w-0">
            <span className="block text-[13px] font-bold leading-tight text-white">{t.title}</span>
            <span className="mt-0.5 block break-keep text-[11px] leading-snug text-gray-400">{t.text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * 구도 그림 + 요령 네 가지.
 * fit: 스크롤 없는 화면용 — 그림이 남는 높이를 채우고(작아질 수 있음), 요령은 2×2 로 촘촘하게.
 */
export function ShootingGuide({ kind, compact = false, fit = false }: { kind: ShotKind; compact?: boolean; fit?: boolean }) {
  if (fit)
    return (
      <div className="flex h-full min-h-0 flex-col gap-2">
        {!compact && (
          <div className="flex min-h-[72px] flex-1 items-center justify-center">
            <ShotDiagram kind={kind} className="h-full max-h-[200px] w-full" />
          </div>
        )}
        <ul className="grid shrink-0 grid-cols-2 gap-1.5">
          {SHOT_TIPS[kind].map((t, i) => (
            <li key={t.title} className="flex gap-2 rounded-xl border border-white/10 bg-black/20 px-2.5 py-2">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-white">{i + 1}</span>
              <span className="min-w-0">
                <span className="block text-[13px] font-bold leading-tight text-white">{t.title}</span>
                <span className="mt-0.5 block break-keep text-[11px] leading-snug text-gray-400">{t.text}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      {!compact && <ShotDiagram kind={kind} className="w-full max-w-[320px] mx-auto" />}
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {SHOT_TIPS[kind].map((t, i) => (
          <li key={t.title} className="flex gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2.5">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-white">{i + 1}</span>
            <span className="min-w-0">
              <span className="block text-sm font-bold text-white">{t.title}</span>
              <span className="block break-keep text-xs leading-snug text-gray-400">{t.text}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
