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

/** 위에서 내려다본 촬영 배치 그림 */
export type KickFoot = "right" | "left";

/**
 * foot (rear 만): 차는 사람이 어느 발잡이인지.
 *   right — 오른발잡이는 공 왼쪽 뒤에서 달려온다 → 폰은 공 오른쪽 뒤 (차는 사람 반대쪽)
 *   left  — 거울처럼 뒤집어, 왼발잡이는 공 오른쪽 뒤에서 → 폰은 공 왼쪽 뒤
 * 달려오는 사람이 폰과 공 사이를 지나가면 찬 순간 공이 가려지므로 폰은 늘 반대쪽에 둔다.
 * 분석 코드는 방향을 가정하지 않아 어느 쪽이든 잴 수 있다.
 */
export function ShotDiagram({ kind, foot = "right", className = "" }: { kind: ShotKind; foot?: KickFoot; className?: string }) {
  const kicker = "#FFB020";
  const grass = "#123a1e";
  const line = "rgba(255,255,255,0.55)";
  const ball = "#ffffff";
  const path = "var(--color-neon-green)";
  const phone = "var(--color-neon-blue)";
  return (
    <svg viewBox="0 0 200 120" className={className} role="img" aria-label={kind === "side" ? "공이 가는 길 옆에서 직각으로 찍는 배치" : foot === "right" ? "오른발잡이: 차는 사람은 공 왼쪽 뒤에서 달려오고, 폰은 공 오른쪽 뒤 대각선에서 골대를 향해 찍는 배치" : "왼발잡이: 차는 사람은 공 오른쪽 뒤에서 달려오고, 폰은 공 왼쪽 뒤 대각선에서 골대를 향해 찍는 배치"}>
      <rect x="0" y="0" width="200" height="120" rx="10" fill={grass} />
      {kind === "side" ? (
        <>
          {/* 공이 왼쪽에서 오른쪽으로, 폰은 아래에서 직각으로 본다 */}
          <circle cx="30" cy="48" r="6" fill={ball} />
          <path d="M42 48 H168" stroke={path} strokeWidth="3" strokeDasharray="7 5" fill="none" />
          <path d="M168 40 L182 48 L168 56 Z" fill={path} />
          <path d="M100 98 L52 58 M100 98 L148 58" stroke={phone} strokeOpacity="0.5" strokeWidth="1.5" fill="none" />
          <rect x="92" y="96" width="16" height="10" rx="2" fill={phone} />
          <path d="M100 90 V66" stroke={phone} strokeWidth="2" />
          <path d="M95 70 L100 62 L105 70" stroke={phone} strokeWidth="2" fill="none" />
          <text x="112" y="86" fill={line} fontSize="10">90°</text>
        </>
      ) : (
        <g transform={foot === "left" ? "translate(200 0) scale(-1 1)" : undefined}>
          {/* 위쪽에 골대, 가운데 공, 폰은 공 뒤 대각선 아래에서 공과 골대를 함께 본다 (공과 골대가 모두 시야 안).
              그림은 오른발잡이 기준 — 왼발잡이는 g 를 좌우로 뒤집는다 */}
          {/* 차는 사람: 공 왼쪽 뒤에서 달려와(점선) 공 옆에 선다 — 위에서 본 머리·어깨 */}
          <path d="M84 116 L110 92" stroke={kicker} strokeOpacity="0.7" strokeWidth="2" strokeDasharray="3 3" fill="none" />
          <ellipse cx="118" cy="85" rx="9" ry="5" fill={kicker} transform="rotate(40 118 85)" />
          <circle cx="118" cy="85" r="3.6" fill="#3a2600" />
          <path d="M40 14 H160" stroke={line} strokeWidth="1.5" />
          <rect x="80" y="8" width="40" height="7" fill="none" stroke="#fff" strokeWidth="3" />
          <path d="M154 106 L70 6 M154 106 L132 6" stroke={phone} strokeOpacity="0.5" strokeWidth="1.5" fill="none" />
          <circle cx="136" cy="74" r="6" fill={ball} />
          <path d="M131 65 Q116 40 102 24" stroke={path} strokeWidth="3" strokeDasharray="7 5" fill="none" />
          <path d="M95 28 L100 15 L107 27 Z" fill={path} />
          <rect x="146" y="100" width="16" height="10" rx="2" fill={phone} transform="rotate(-35 154 105)" />
        </g>
      )}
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
