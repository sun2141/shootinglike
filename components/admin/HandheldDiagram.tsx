/**
 * 손촬영 테스트 항목별 촬영 그림 (SVG, 그림 파일 없음 — 인쇄해도 선명).
 *   ① 위에서 본 배치: 골대·공·차는 사람·폰 위치(각도·거리)·폰이 보는 방향
 *   ② 자세: 폰 높이(무릎·가슴·머리 위)와 잡는 법(삼각대·두 손·한 손·따라 돌리기)
 *   ③ 폰 화면: 가로/세로, 골대가 보이는 정도, 줌, 공 크기, 설정(fps 등)
 * 항목별 값은 lib/handheld-tests.ts 의 diagram.
 */
import type { Diagram } from "@/lib/handheld-tests";

const PAL = {
  dark: { fg: "#e5e7eb", dim: "#6b7280", line: "rgba(255,255,255,0.18)", field: "#0f2a18", accent: "#39FF14", phone: "#04d9ff", kicker: "#FFB020", bg: "transparent", screen: "#0b1f12" },
  light: { fg: "#111827", dim: "#6b7280", line: "#d1d5db", field: "#e8f5e9", accent: "#15803d", phone: "#0369a1", kicker: "#c2410c", bg: "#ffffff", screen: "#dcfce7" },
};

const rad = (d: number) => (d * Math.PI) / 180;

/** 폰 아이콘 (위에서 본 모습): 중심 (x, y), 바라보는 방향 dir(라디안) */
function PhoneTop({ x, y, dir, color, fov, dashed }: { x: number; y: number; dir: number; color: string; fov: number; dashed?: boolean }) {
  const len = 34;
  const a1 = dir - rad(fov / 2);
  const a2 = dir + rad(fov / 2);
  return (
    <g>
      <path
        d={`M${x},${y} L${x + len * Math.cos(a1)},${y + len * Math.sin(a1)} L${x + len * Math.cos(a2)},${y + len * Math.sin(a2)} Z`}
        fill={color}
        opacity={dashed ? 0.08 : 0.16}
      />
      <rect
        x={-5}
        y={-3}
        width={10}
        height={6}
        rx={1.5}
        transform={`translate(${x},${y}) rotate(${(dir * 180) / Math.PI + 90})`}
        fill={dashed ? "none" : color}
        stroke={color}
        strokeWidth={1.2}
        strokeDasharray={dashed ? "2 1.5" : undefined}
      />
    </g>
  );
}

function TopView({ d, p }: { d: Diagram; p: (typeof PAL)["dark"] }) {
  // 골대가 위, 공은 아래쪽 가운데. 폰은 차는 사람 반대쪽(오른쪽)
  const gx = 60;
  const bx = 60;
  const by = 92;
  const place = (angle: number, dist: number) => {
    const r = Math.min(52, 12 + 13 * Math.log2(1 + dist));
    let x = bx + r * Math.sin(rad(angle));
    let y = by + r * Math.cos(rad(angle));
    x = Math.min(112, Math.max(8, x));
    y = Math.min(142, Math.max(20, y));
    return { x, y, dir: Math.atan2(by - y, bx - x) };
  };
  const fov = d.zoom === 2 ? 22 : d.zoom === 0.5 ? 70 : 42;
  const me = place(d.angle, d.dist);
  const tri = d.pair ? place(38, 6) : null;
  const hand = d.pair ? { x: tri!.x + 9, y: tri!.y - 9, dir: Math.atan2(by - (tri!.y - 9), bx - (tri!.x + 9)) } : me;
  return (
    <g>
      <text x={4} y={9} fontSize={8} fill={p.dim}>
        위에서
      </text>
      <rect x={2} y={12} width={116} height={134} rx={6} fill={p.field} />
      {/* 골대 (위) */}
      <path d={`M${gx - 22},18 L${gx - 22},24 L${gx + 22},24 L${gx + 22},18`} fill="none" stroke={p.fg} strokeWidth={2} />
      <line x1={8} y1={18} x2={112} y2={18} stroke={p.line} strokeWidth={1} />
      {/* 슛 방향 */}
      <line x1={bx} y1={by - 6} x2={gx} y2={30} stroke={p.accent} strokeWidth={1.4} strokeDasharray="3 2.5" markerEnd="url(#hh-arrow)" />
      {/* 차는 사람 (왼쪽 뒤에서 달려옴) */}
      <line x1={bx - 26} y1={by + 26} x2={bx - 8} y2={by + 6} stroke={p.kicker} strokeWidth={1} strokeDasharray="2 2" />
      <circle cx={bx - 8} cy={by + 6} r={3.6} fill={p.kicker} />
      {/* 공 */}
      <circle cx={bx} cy={by} r={3} fill={p.fg} />
      {tri && <PhoneTop x={tri.x} y={tri.y} dir={tri.dir} color={p.dim} fov={42} dashed />}
      <PhoneTop x={hand.x} y={hand.y} dir={hand.dir} color={p.phone} fov={fov} />
      {d.hold === "pan" && (
        <path
          d={`M${hand.x - 10},${hand.y - 12} Q${hand.x},${hand.y - 20} ${hand.x + 10},${hand.y - 12}`}
          fill="none"
          stroke={p.phone}
          strokeWidth={1.2}
          markerEnd="url(#hh-arrow-p)"
        />
      )}
      <text x={60} y={142} fontSize={7.5} textAnchor="middle" fill={p.fg}>
        {d.pair ? "삼각대 옆에서 같이" : d.angle < 20 ? `공 바로 뒤 · ${d.dist}m` : d.angle >= 60 ? `옆 ${d.angle}° · ${d.dist}m` : `대각선 ${d.angle}° · ${d.dist}m`}
      </text>
    </g>
  );
}

function Pose({ d, p }: { d: Diagram; p: (typeof PAL)["dark"] }) {
  const x = 60;
  const ground = 132;
  const h = d.height ?? "chest";
  const phoneY = h === "low" ? 104 : h === "high" ? 42 : 76;
  const label = h === "low" ? "무릎 높이 (0.6m)" : h === "high" ? "머리 위 (1.8m↑)" : "가슴 높이 (1.2m)";
  const holdLabel = { tripod: "삼각대 고정", two: "두 손 · 팔꿈치 붙이기", one: "한 손으로 편하게", pan: "공 따라 돌리기" }[d.hold];
  const px = x + 20;
  return (
    <g transform="translate(120,0)">
      <text x={4} y={9} fontSize={8} fill={p.dim}>
        자세
      </text>
      <rect x={2} y={12} width={116} height={134} rx={6} fill="none" stroke={p.line} />
      <line x1={10} y1={ground} x2={110} y2={ground} stroke={p.dim} strokeWidth={1} />
      {d.hold === "tripod" ? (
        <g stroke={p.fg} strokeWidth={1.4}>
          <line x1={px} y1={phoneY + 6} x2={px - 12} y2={ground} />
          <line x1={px} y1={phoneY + 6} x2={px + 12} y2={ground} />
          <line x1={px} y1={phoneY + 6} x2={px} y2={ground} />
        </g>
      ) : h === "low" ? (
        // 쪼그려 앉은 사람
        <g stroke={p.fg} strokeWidth={1.6} fill="none" strokeLinecap="round">
          <circle cx={x - 8} cy={88} r={6} />
          <line x1={x - 8} y1={94} x2={x - 10} y2={114} />
          <polyline points={`${x - 10},114 ${x + 2},118 ${x - 4},${ground}`} />
          <polyline points={`${x - 10},114 ${x - 18},120 ${x - 14},${ground}`} />
          <line x1={x - 9} y1={100} x2={px - 5} y2={phoneY} />
          {d.hold !== "one" && <line x1={x - 9} y1={102} x2={px - 5} y2={phoneY + 3} />}
        </g>
      ) : (
        <g stroke={p.fg} strokeWidth={1.6} fill="none" strokeLinecap="round">
          <circle cx={x - 8} cy={46} r={7} />
          <line x1={x - 8} y1={53} x2={x - 8} y2={96} />
          <line x1={x - 8} y1={96} x2={x - 16} y2={ground} />
          <line x1={x - 8} y1={96} x2={x} y2={ground} />
          {h === "high" ? (
            <>
              <line x1={x - 8} y1={60} x2={px - 5} y2={phoneY} />
              {d.hold !== "one" && <line x1={x - 8} y1={62} x2={px - 4} y2={phoneY + 4} />}
            </>
          ) : d.hold === "two" ? (
            <>
              <polyline points={`${x - 8},60 ${x - 6},74 ${px - 5},${phoneY}`} />
              <polyline points={`${x - 8},62 ${x - 3},78 ${px - 5},${phoneY + 3}`} />
            </>
          ) : (
            <line x1={x - 8} y1={60} x2={px - 5} y2={phoneY} />
          )}
          {d.hold === "one" && <line x1={x - 8} y1={60} x2={x - 16} y2={86} />}
        </g>
      )}
      <rect x={px - 5} y={phoneY - 7} width={6} height={12} rx={1.5} fill={p.phone} />
      {d.hold === "pan" && (
        <path d={`M${px + 6},${phoneY - 12} Q${px + 16},${phoneY - 2} ${px + 6},${phoneY + 10}`} fill="none" stroke={p.phone} strokeWidth={1.2} markerEnd="url(#hh-arrow-p)" />
      )}
      <line x1={px + 12} y1={phoneY} x2={px + 12} y2={ground} stroke={p.dim} strokeWidth={0.8} strokeDasharray="2 2" />
      <text x={60} y={20 + 4} fontSize={7.5} textAnchor="middle" fill={p.fg}>
        {holdLabel}
      </text>
      <text x={60} y={142} fontSize={7.5} textAnchor="middle" fill={p.fg}>
        {label}
      </text>
    </g>
  );
}

function Screen({ d, p }: { d: Diagram; p: (typeof PAL)["dark"] }) {
  const portrait = !!d.portrait;
  const W = portrait ? 46 : 100;
  const H = portrait ? 82 : 58;
  const sx = 60 - W / 2;
  const sy = 72 - H / 2;
  const dusk = d.env === "dusk";
  // 골대 크기: 줌·거리로 대충. 일부만이면 왼쪽이 잘리게
  const scale = (d.zoom === 2 ? 1.5 : d.zoom === 0.5 ? 0.55 : 1) * (d.dist >= 10 ? 0.7 : d.dist <= 3 ? 1.25 : 1);
  const gw = 46 * scale;
  const gh = 15 * scale;
  const gx = d.goal === "partial" ? sx - gw * 0.45 : 60 - gw / 2 + (portrait ? 0 : 8);
  const gy = sy + H * 0.28;
  const ballR = Math.max(1.2, (d.dist <= 3 ? 4.5 : d.dist >= 10 ? 1.4 : 2.6) * (d.zoom === 2 ? 1.6 : d.zoom === 0.5 ? 0.6 : 1));
  return (
    <g transform="translate(240,0)">
      <text x={4} y={9} fontSize={8} fill={p.dim}>
        폰 화면
      </text>
      <rect x={2} y={12} width={116} height={134} rx={6} fill="none" stroke={p.line} />
      <defs>
        <clipPath id={`hh-scr-${portrait ? "p" : "l"}`}>
          <rect x={sx} y={sy} width={W} height={H} rx={3} />
        </clipPath>
      </defs>
      <rect x={sx - 3} y={sy - 3} width={W + 6} height={H + 6} rx={5} fill="none" stroke={p.fg} strokeWidth={1.6} />
      <g clipPath={`url(#hh-scr-${portrait ? "p" : "l"})`}>
        <rect x={sx} y={sy} width={W} height={H} fill={dusk ? "#1f2937" : p.screen} />
        <rect x={sx} y={sy} width={W} height={H * 0.3} fill={dusk ? "#111827" : p.bg === "transparent" ? "#0b1530" : "#e0f2fe"} />
        {d.goal !== "none" && (
          <path d={`M${gx},${gy + gh} L${gx},${gy} L${gx + gw},${gy} L${gx + gw},${gy + gh}`} fill="none" stroke={dusk ? "#9ca3af" : p.fg} strokeWidth={1.6} />
        )}
        {d.env === "busy" && (
          <g fill={p.kicker} opacity={0.8}>
            <circle cx={sx + W * 0.8} cy={gy + 2} r={2} />
            <rect x={sx + W * 0.8 - 1.5} y={gy + 4} width={3} height={7} />
            <circle cx={sx + W * 0.15} cy={gy - 2} r={4} fill="#22c55e" />
          </g>
        )}
        <circle cx={60 + (portrait ? 0 : -6)} cy={sy + H * 0.8} r={ballR} fill={dusk ? "#d1d5db" : p.fg} />
      </g>
      {d.zoom && d.zoom !== 1 && (
        <text x={sx + W - 2} y={sy + H - 3} fontSize={7} textAnchor="end" fill={p.accent} fontWeight="bold">
          {d.zoom === 2 ? "2×" : "0.5×"}
        </text>
      )}
      <text x={60} y={142} fontSize={7.5} textAnchor="middle" fill={p.fg}>
        {[d.fps ?? "60fps", portrait ? "세로" : "가로", d.goal === "full" ? "골대 전체" : d.goal === "partial" ? "골대 일부" : "골대 없음"].join(" · ")}
      </text>
      {d.env && (
        <text x={60} y={24} fontSize={7.5} textAnchor="middle" fill={p.kicker}>
          {d.env === "dusk" ? "해 질 녘 · 조명" : "배경이 움직임"}
        </text>
      )}
    </g>
  );
}

export default function HandheldDiagram({ d, theme = "dark", className = "" }: { d: Diagram; theme?: "dark" | "light"; className?: string }) {
  const p = PAL[theme];
  return (
    <svg viewBox="0 0 360 148" className={className} role="img" aria-label="촬영 위치 그림" style={{ fontFamily: "inherit" }}>
      <defs>
        <marker id="hh-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M0,0 L6,3 L0,6 Z" fill={p.accent} />
        </marker>
        <marker id="hh-arrow-p" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M0,0 L6,3 L0,6 Z" fill={p.phone} />
        </marker>
      </defs>
      <TopView d={d} p={p} />
      <Pose d={d} p={p} />
      <Screen d={d} p={p} />
    </svg>
  );
}
