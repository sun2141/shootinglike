import { useId } from "react";
import { TipsList } from "./TipsList";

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
  const chalk = "#f4f1e8";
  const path = "#ffd35c";
  const pitchLine = { stroke: "#e7cf83", strokeOpacity: 0.5, strokeWidth: 1, fill: "none" };
  if (kind === "side")
    return (
      <svg viewBox="0 0 200 120" className={className} role="img" aria-label="공이 가는 길 옆에서 직각으로 찍는 배치">
        {/* 경기장: 멀어질수록 좁아지는 바닥 */}
        <path d="M26 14 H174 L198 116 H2 Z" fill="#12573b" fillOpacity="0.5" />
        <path d="M26 14 H174 L198 116 H2 Z M100 14 V116" {...pitchLine} />
        <ellipse cx="100" cy="62" rx="27" ry="17" {...pitchLine} />
        {/* 공이 왼쪽에서 오른쪽으로, 폰은 아래에서 직각으로 본다 */}
        <polygon points="100,99 50,54 150,54" fill={path} fillOpacity="0.16" />
        <path d="M100 99 L50 54 M100 99 L150 54" stroke={path} strokeOpacity="0.8" strokeWidth="1" strokeDasharray="3 2.5" fill="none" />
        <SoccerBall cx={32} cy={48} r={6.5} />
        <path d="M43 48 H164" stroke={path} strokeOpacity="0.25" strokeWidth="6" strokeLinecap="round" fill="none" />
        <path d="M43 48 H164" stroke={path} strokeWidth="2.4" strokeDasharray="7 5" fill="none" />
        <path d="M163 41.5 L175 48 L163 54.5 Z" fill={path} />
        <rect x="91" y="97" width="18" height="11" rx="2.4" fill="#0b2c1f" stroke={chalk} strokeWidth="1.3" />
        <path d="M100 91 V68 M95.5 72.5 L100 67 L104.5 72.5" stroke={chalk} strokeWidth="1.6" fill="none" />
        <text x="111" y="87" fill={chalk} fontSize="9">90°</text>
      </svg>
    );
  // 오른발잡이 기준 좌표. 왼발잡이는 그림(g)을 좌우로 뒤집고, 글자는 뒤집히지 않게 x 만 옮긴다.
  const m = foot === "left";
  const X = (x: number) => (m ? 200 - x : x);
  const anchor = (a: "start" | "end") => (m ? (a === "start" ? "end" : "start") : a);
  const kick = m ? "왼발" : "오른발";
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
        <rect width="200" height="140" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        {/* 경기장: 멀어질수록 좁아지는 바닥 */}
        <path d="M28 14 H172 L196 140 H4 Z" fill="#12573b" fillOpacity="0.5" />
        <path d="M28 14 H172 L196 140 H4 Z M60 14 L55 50 H145 L140 14 M80 14 L78 28 H122 L120 14 M84 50 Q100 64 116 50" {...pitchLine} />
        <ellipse cx="100" cy="140" rx="34" ry="20" {...pitchLine} />
        <g transform={m ? "translate(200 0) scale(-1 1)" : undefined}>
          {/* 폰이 찍는 범위 */}
          <polygon points={`160,126 ${ray(-70)} ${ray(-12)}`} fill={path} fillOpacity="0.15" />
          <path d={`M160 126 L${ray(-70)} M160 126 L${ray(-12)}`} stroke={path} strokeOpacity="0.85" strokeWidth="1.1" strokeDasharray="4 3" fill="none" />
          {/* 골대 */}
          <path d="M83 14 V4 H117 V14" fill="#f4f1e8" fillOpacity="0.12" stroke={chalk} strokeWidth="2" strokeLinejoin="round" />
          {/* 차는 사람: 공 왼쪽 뒤에서 달려와(점선) 오른발로 찬다 — 위에서 본 어깨·머리·차는 발 (디딤발은 헷갈려 그리지 않음) */}
          <path d="M66 138 L104 104" stroke={path} strokeOpacity="0.8" strokeWidth="1.6" strokeDasharray="3 3" fill="none" />
          <g transform="translate(114 92) scale(1.25) translate(-114 -92)">
            <ellipse cx="112" cy="97" rx="9" ry="4.5" fill="#d8b04a" stroke="#fbeaa4" strokeWidth="0.8" transform="rotate(46 112 97)" />
            <circle cx="112" cy="97" r="3.6" fill="#0b2c1f" stroke="#fbeaa4" strokeWidth="0.7" />
            <ellipse cx="121" cy="95" rx="4.2" ry="2.3" fill={chalk} stroke="#0b2c1f" strokeWidth="0.6" transform="rotate(-44 121 95)" />
          </g>
          {/* 공과 날아가는 길 */}
          <path d="M125 72 Q113 46 102 22" stroke={path} strokeOpacity="0.25" strokeWidth="7" strokeLinecap="round" fill="none" />
          <path d="M125 72 Q113 46 102 22" stroke={path} strokeWidth="2.4" strokeDasharray="7 5" fill="none" />
          <circle cx="100" cy="17" r="7" fill={path} opacity="0.3" />
          <circle cx="100" cy="17" r="3.6" fill={path} />
          <SoccerBall cx={129} cy={80} r={6.5} />
          {/* 폰 */}
          <rect x="152" y="121" width="16" height="10" rx="2" fill="#0b2c1f" stroke={chalk} strokeWidth="1.3" transform="rotate(-48 160 126)" />
        </g>
      </g>
      <g fontSize="7.5" fill={chalk}>
        <text x={X(78)} y="11" textAnchor={anchor("end")}>골대</text>
        <text x={X(144)} y="136" textAnchor={anchor("end")} fontWeight="bold">폰</text>
        <text x={X(130)} y="106" textAnchor={anchor("start")} fill={path} fontWeight="bold">{kick}로 킥</text>
      </g>
    </svg>
  );
}

/** 구도별 요령 네 가지 (한두 줄에 들어가는 길이) */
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
  return <TipsList tips={SHOT_TIPS_SHORT[kind]} />;
}
