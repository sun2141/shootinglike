/**
 * 홈 그림: 비스듬히 내려다본 밤 경기장, 유리 공, 골대로 감아 들어가는 금빛 궤적.
 * 경기장은 120×80 m 평면을 그려 한 번에 기울인다 (matrix). 그림 파일 없이 SVG 로만.
 */
const R = 40;
const at = (deg: number, r: number, cx = 0, cy = 0) => [cx + r * Math.sin((deg * Math.PI) / 180), cy - r * Math.cos((deg * Math.PI) / 180)] as const;
const pts = (ps: (readonly [number, number])[]) => ps.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
const FIVE = [0, 1, 2, 3, 4];

const center = FIVE.map((i) => at(72 * i, 0.36 * R));
const outer = FIVE.map((i) => {
  const [cx, cy] = at(36 + 72 * i, 0.98 * R);
  return FIVE.map((k) => at(180 + 36 + 72 * i + 36 + 72 * k, 0.34 * R, cx, cy));
});
const near = (p: readonly [number, number], q: (readonly [number, number])[]) => [...q].sort((a, b) => Math.hypot(a[0] - p[0], a[1] - p[1]) - Math.hypot(b[0] - p[0], b[1] - p[1]))[0];
const seams = FIVE.flatMap((i) => {
  const s = at(72 * i, 0.68 * R);
  return [[center[i], s], [s, near(s, outer[i])], [s, near(s, outer[(i + 4) % 5])]] as const;
});

export function HeroPitch({ className = "" }: { className?: string }) {
  const path = "M96 168 C150 118 236 62 330 72";
  return (
    <svg viewBox="0 0 390 262" className={className} preserveAspectRatio="xMidYMid meet" aria-hidden>
      <defs>
        <linearGradient id="hp-turf" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#0c4a33" />
          <stop offset="1" stopColor="#12633f" />
        </linearGradient>
        <linearGradient id="hp-trail" gradientUnits="userSpaceOnUse" x1="96" y1="168" x2="330" y2="72">
          <stop offset="0" stopColor="#ffe9a0" stopOpacity="0.25" />
          <stop offset="0.35" stopColor="#ffd866" />
          <stop offset="1" stopColor="#fff3c4" />
        </linearGradient>
        <radialGradient id="hp-glass" cx="0.34" cy="0.28" r="0.85">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.62" />
          <stop offset="0.45" stopColor="#a9cdb9" stopOpacity="0.34" />
          <stop offset="0.85" stopColor="#1c5c43" stopOpacity="0.62" />
          <stop offset="1" stopColor="#d9efe2" stopOpacity="0.55" />
        </radialGradient>
        <clipPath id="hp-ball">
          <circle r={R} />
        </clipPath>
        <filter id="hp-glow" x="-20%" y="-40%" width="140%" height="180%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>

      {/* 경기장 옆면(두께)과 잔디 */}
      <path d="M-42 158 L112 258 L418 126 V132 L112 266 L-42 165 Z" fill="#062a1d" />
      <g transform="matrix(2.55 -1.1 1.925 1.25 -42 158)">
        <rect width="120" height="80" fill="url(#hp-turf)" />
        {[1, 3, 5, 7].map((i) => (
          <rect key={i} x={i * 15} width="15" height="80" fill="#ffffff" opacity="0.045" />
        ))}
        <g fill="none" stroke="#e7cf83" strokeOpacity="0.62" strokeWidth="0.55">
          <rect x="4" y="4" width="112" height="72" />
          <path d="M60 4 V76 M99.5 20 H116 M99.5 20 V60 H116 M110.5 31 H116 M110.5 31 V49 H116 M20.5 20 H4 M20.5 20 V60 H4 M9.5 31 H4 M9.5 31 V49 H4 M99.5 33 A9 9 0 0 0 99.5 47 M20.5 33 A9 9 0 0 1 20.5 47" />
          <circle cx="60" cy="40" r="9.2" />
        </g>
      </g>

      {/* 골대: 골라인(u=116) 위에 세운다 */}
      <g transform="translate(330.8 80.4)" fill="none" stroke="#f6f3e6" strokeLinejoin="round" strokeLinecap="round">
        <path d="M-15 -9.8 V-32 L15 -12.2 V9.8 M-15 -32 L-4 -36 L26 -16.5 L15 -12.2 M26 -16.5 V5" strokeWidth="2" />
        <path d="M-9 -28 V-6 M-3 -24 V-2 M3 -20 V2 M9 -16 V6 M-15 -24.6 L15 -4.9 M-15 -17.2 L15 2.5" strokeWidth="0.6" strokeOpacity="0.55" />
      </g>

      {/* 궤적 */}
      <path d={path} fill="none" stroke="#ffcf4a" strokeWidth="9" strokeLinecap="round" opacity="0.55" filter="url(#hp-glow)" />
      <path d={path} fill="none" stroke="url(#hp-trail)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="330" cy="72" r="9" fill="#ffd866" opacity="0.55" filter="url(#hp-glow)" />
      <circle cx="330" cy="72" r="4" fill="#fff6d2" />

      {/* 공 */}
      <ellipse cx="88" cy="211" rx="38" ry="11" fill="#03150e" opacity="0.6" />
      <g transform="translate(84 172) rotate(-14)">
        <circle r={R} fill="#0d3e2c" />
        <circle r={R} fill="url(#hp-glass)" />
        <g clipPath="url(#hp-ball)">
          <g fill="#eaf6ee" fillOpacity="0.24" stroke="#f3faf5" strokeOpacity="0.85" strokeWidth="1.1" strokeLinejoin="round">
            <polygon points={pts(center)} />
            {outer.map((o, i) => (
              <polygon key={i} points={pts(o)} />
            ))}
          </g>
          <g stroke="#f3faf5" strokeOpacity="0.8" strokeWidth="1.1">
            {seams.map(([a, b], i) => (
              <line key={i} x1={a[0].toFixed(1)} y1={a[1].toFixed(1)} x2={b[0].toFixed(1)} y2={b[1].toFixed(1)} />
            ))}
          </g>
        </g>
        <circle r={R - 0.6} fill="none" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.2" />
      </g>
      <ellipse cx="70" cy="152" rx="13" ry="7" fill="#fff" opacity="0.4" transform="rotate(-32 70 152)" />
    </svg>
  );
}
