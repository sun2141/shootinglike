/**
 * 골대 모서리 찍기 안내 그림 (앞에서 본 골대).
 * 지금 찍을 곳을 깜박이는 원으로, 찍은 곳은 초록(모서리)·노랑(보이는 끝), 건너뛴 곳은 회색 X 로 보여 준다.
 * 지금 차례가 '보이는 끝' 이면 그 끝이 놓일 기둥·크로스바를 노랗게 칠한다.
 */
import type { GoalMode } from "@/lib/rearview/goal-taps";

// 왼쪽 아래 · 오른쪽 아래 · 오른쪽 위 · 왼쪽 위
const C: [number, number][] = [
  [30, 78],
  [170, 78],
  [170, 18],
  [30, 18],
];
// 보이는 끝을 찍을 선: 왼 기둥 / 오른 기둥 / 크로스바 / 크로스바
const EDGE_SEG: [number, number, number, number][] = [
  [30, 18, 30, 78],
  [170, 18, 170, 78],
  [30, 18, 170, 18],
  [30, 18, 170, 18],
];

export function GoalMap({ modes, current, edge }: { modes: GoalMode[]; current: number; edge: boolean }) {
  const green = "var(--color-neon-green)";
  const yellow = "#FFD400";
  return (
    <svg viewBox="0 0 200 92" className="w-full max-w-[220px]" role="img" aria-label="골대 그림 — 지금 찍을 곳이 깜박입니다">
      <line x1="4" y1="78" x2="196" y2="78" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
      <path d="M30 78 V18 H170 V78" fill="none" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
      {edge && current < 4 && (
        <line
          x1={EDGE_SEG[current][0]}
          y1={EDGE_SEG[current][1]}
          x2={EDGE_SEG[current][2]}
          y2={EDGE_SEG[current][3]}
          stroke={yellow}
          strokeWidth="6"
          strokeLinecap="round"
          opacity="0.8"
        />
      )}
      {C.map(([x, y], i) => {
        const m = modes[i];
        if (m === "none")
          return (
            <g key={i} stroke="#888" strokeWidth="2.5" strokeLinecap="round">
              <line x1={x - 6} y1={y - 6} x2={x + 6} y2={y + 6} />
              <line x1={x + 6} y1={y - 6} x2={x - 6} y2={y + 6} />
            </g>
          );
        if (m)
          return <circle key={i} cx={x} cy={y} r="6" fill={m === "edge" ? yellow : green} stroke="#000" strokeWidth="1" />;
        if (i === current)
          return (
            <g key={i}>
              <circle cx={x} cy={y} r="11" fill="none" stroke={edge ? yellow : green} strokeWidth="2.5">
                <animate attributeName="r" values="8;13;8" dur="1.2s" repeatCount="indefinite" />
              </circle>
              <text x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="bold" fill={edge ? yellow : green}>
                {i + 1}
              </text>
            </g>
          );
        return (
          <text key={i} x={x} y={y + 4} textAnchor="middle" fontSize="10" fill="rgba(255,255,255,0.45)">
            {i + 1}
          </text>
        );
      })}
    </svg>
  );
}
