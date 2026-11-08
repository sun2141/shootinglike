/**
 * 골대 모서리 찍기 (앱 프리킥 측정 · 관리자 refauto 수정 화면 공용).
 *
 * 골대 차례는 왼쪽 아래 → 오른쪽 아래 → 오른쪽 위 → 왼쪽 위. 차례마다
 *   corner: 모서리를 찍음
 *   edge:   모서리가 가려지거나 화면 밖이라 '보이는 끝'을 찍음 — 기둥 아래 차례면 기둥이 보이는 가장 아래,
 *           위 모서리 차례면 크로스바가 보이는 끝 (그 점은 해당 기둥·크로스바 3D 선 위에 있다고 본다)
 *   none:   아예 안 보여 건너뜀
 */
import { goalInfoOk, type GoalLineKey, type GoalLines } from './calibrate';

export type Pt = [number, number];
export type GoalMode = 'corner' | 'edge' | 'none';

export const CORNER_STEPS = ['골대 왼쪽 기둥 아래 (땅에 닿는 곳)', '골대 오른쪽 기둥 아래', '골대 오른쪽 위 모서리', '골대 왼쪽 위 모서리'] as const;
export const EDGE_STEPS = [
  '왼쪽 기둥이 보이는 가장 아래 지점',
  '오른쪽 기둥이 보이는 가장 아래 지점',
  '크로스바가 보이는 가장 오른쪽 끝',
  '크로스바가 보이는 가장 왼쪽 끝',
] as const;
/** 모서리 대신 찍은 점이 놓이는 골대 선 */
export const EDGE_LINE: GoalLineKey[] = ['postL', 'postR', 'bar', 'bar'];
/** 모서리가 놓이는 골대 선 (왼쪽 아래는 왼 기둥, 오른쪽 위는 오른 기둥과 크로스바 …) */
const CORNER_LINES: GoalLineKey[][] = [['postL'], ['postR'], ['postR', 'bar'], ['postL', 'bar']];

export function onGoalLine(i: number, mode: GoalMode | undefined, key: GoalLineKey): boolean {
  if (mode === 'corner') return CORNER_LINES[i].includes(key);
  return mode === 'edge' && EDGE_LINE[i] === key;
}

/** 찍은 점들 → 보정 입력 (안 보인 모서리는 null, 대신 찍은 끝은 그 선 위의 점) */
export function goalInput(pts: (Pt | null)[], modes: GoalMode[]): { goal: (Pt | null)[]; lines: GoalLines } {
  const goal = [0, 1, 2, 3].map((i) => (modes[i] === 'corner' ? (pts[i] ?? null) : null));
  const lines: GoalLines = {};
  for (const key of ['postL', 'postR', 'bar'] as GoalLineKey[]) {
    const idx = [0, 1, 2, 3].filter((i) => pts[i] && onGoalLine(i, modes[i], key));
    // 모서리 대신 찍은 점이 있는 선만 (모서리끼리는 이미 점으로 들어간다)
    if (idx.some((i) => modes[i] === 'edge') && idx.length >= 2) lines[key] = idx.map((i) => pts[i] as Pt);
  }
  return { goal, lines };
}

/** 4차례를 다 정했고, 계산할 수 있을 만큼 보이는지 */
export function goalTapsOk(pts: (Pt | null)[], modes: GoalMode[]): boolean {
  if (modes.length < 4) return false;
  const gi = goalInput(pts, modes);
  return goalInfoOk(gi.goal, gi.lines);
}

/** 화면에 이을 골대 변: 양 끝이 같은 선 위에 있을 때만 (골라인은 두 아래 모서리를 다 찍었을 때) */
export function goalSides(pts: (Pt | null)[], modes: GoalMode[]): [Pt, Pt][] {
  const sides: [number, number, GoalLineKey | 'line'][] = [
    [0, 1, 'line'],
    [1, 2, 'postR'],
    [2, 3, 'bar'],
    [3, 0, 'postL'],
  ];
  const out: [Pt, Pt][] = [];
  for (const [a, b, key] of sides) {
    const pa = pts[a];
    const pb = pts[b];
    if (!pa || !pb) continue;
    const ok = key === 'line' ? modes[a] === 'corner' && modes[b] === 'corner' : onGoalLine(a, modes[a], key) && onGoalLine(b, modes[b], key);
    if (ok) out.push([pa, pb]);
  }
  return out;
}

/** 공 크기 어림에 쓸 골대 높이 px — 기둥 하나라도 위·아래가 찍혔으면 그것으로 */
export function goalHeightPx(pts: (Pt | null)[], modes: GoalMode[], fallback: number): number {
  const c = (i: number) => (modes[i] === 'corner' ? pts[i] : null);
  const hs = [
    [c(0), c(3)],
    [c(1), c(2)],
  ]
    .filter(([a, b]) => a && b)
    .map(([a, b]) => Math.abs((a as Pt)[1] - (b as Pt)[1]));
  if (hs.length) return hs.reduce((x, y) => x + y, 0) / hs.length;
  const t2 = c(2);
  const t3 = c(3);
  if (t2 && t3) return Math.hypot(t2[0] - t3[0], t2[1] - t3[1]) / 3;
  return fallback;
}

export const GOAL_TOO_LITTLE =
  '골대가 너무 조금 보입니다. 기둥 하나는 땅에 닿는 곳과 꼭대기를 모두 찍고, 크로스바 끝이나 다른 모서리도 하나 찍어 주세요.';
