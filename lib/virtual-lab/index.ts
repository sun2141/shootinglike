/**
 * 가상 영상 실험실: 관리자 화면(app/admin/lab)·API(app/api/admin/lab)·Mac 작업(scripts/virtual-lab/lab.py)이 주고받는 모양과 요약.
 * 조건 목록은 conditions.json 하나를 화면과 Mac 이 같이 읽는다.
 * 저장은 RefautoState 에 실험마다 두 줄: `vlab:<id>`(설정·상태·요약) · `vlab-items:<id>`(영상별 결과).
 */
import conditions from "./conditions.json";

export const RUN_KEY = "vlab:";
export const ITEMS_KEY = "vlab-items:";
/** 손촬영 테스트(lib/handheld-tests.ts OK_ERR)와 같은 기준 */
export const OK_ERR = 0.07;
const BAD_ERR = 0.12;

export type Mode = "virtual" | "degrade";
export type Step = { id: string; label: string; base?: boolean; weak?: string };
export type Condition = { id: string; name: string; on?: boolean; suffix?: string; steps: Step[] };
export type Source = { id: string; file: string; kmh: number };

export const KICKS = conditions.kicksPerStep;
export const VIRTUAL = conditions.virtual as Condition[];
export const DEGRADE = conditions.degrade as Condition[];
export const SOURCES = conditions.sources as Source[];
export const condsOf = (mode: Mode) => (mode === "virtual" ? VIRTUAL : DEGRADE);

export type Config = {
  mode: Mode;
  goal: "adult" | "youth";
  conds: string[];
  sources: string[];
  /** 이 단계만 ("angle-60" 모양). 없으면 고른 조건의 모든 단계 */
  steps?: string[];
  /** 가상 킥 묶음 번호. 0 = 킥 1~3, 1 = 킥 4~6 … (같은 조건을 다른 킥으로 더 잴 때) */
  round?: number;
};
export type RunStatus = "pending" | "working" | "done" | "failed";
export type Run = {
  id: string;
  config: Config;
  status: RunStatus;
  total: number;
  createdAt: string;
  startedAt?: string | null;
  doneAt?: string | null;
  /** 같은 영상으로 다시 잰 실험이면 처음 실험 id */
  from?: string | null;
  error?: string | null;
  /** 측정에 쓴 코드 판 (git) */
  version?: string | null;
  /** 측정 코드(lib/rearview)만의 지문. 이 값이 같으면 같은 앱 측정이다 */
  code?: string | null;
  /** 자동 진행이 만든 실험 */
  auto?: boolean;
  summary?: Summary | null;
};

type Px = [number, number, number];
export type Values = { speedKmh: number | null; distanceM: number | null; elevDeg: number | null; crossZ: number | null };
export type Item = {
  id: string;
  /** 조건 id. orig = 변형하지 않은 원본 */
  cond: string;
  step: string;
  /** 가상: 킥 번호, 변형: 원본 id */
  kick: number | string;
  error?: string | null;
  truth: Values & { bounced?: boolean };
  app: Values & { grade: string; reasons: string[] };
  goalAuto?: { found: boolean; used: boolean; errPx: number | null };
  ballAuto?: { found: boolean; errPx: number; sizeErr: number };
  /** 정답 궤적이 있으면 n 중 good 장면에서 제자리를 잡음, 없으면 잡은 점 수만 */
  tracking?: { n: number | null; good: number; bad: number };
  width?: number;
  height?: number;
  /** 화면 궤적 (시각, x, y) — truth 는 정답(가상) 또는 원본에서 잡은 것(변형) */
  truthPath?: Px[] | null;
  appPath?: Px[] | null;
  imageId?: string | null;
  /** '대충 찍기' 에서 섞은 문제들 */
  mix?: string[] | null;
};

export type StepStat = {
  cond: string;
  step: string;
  label: string;
  n: number;
  measured: number;
  med: number | null;
  /** 킥마다의 속도 오차 (부호 있음, 실패는 빠짐) — 여러 실험을 합칠 때 쓴다 */
  errs?: number[];
  /** 틀린 킥이 가장 먼저 막힌 단계별 개수 */
  stages?: Record<string, number>;
};
export type Summary = { total: number; measured: number; within: number; med: number | null; steps: StepStat[] };

export const median = (a: number[]) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** 속도 오차 (부호 있음). 측정 실패면 null */
export function errOf(i: Item): number | null {
  return i.app.grade !== "failed" && !i.error && i.app.speedKmh && i.truth.speedKmh ? i.app.speedKmh / i.truth.speedKmh - 1 : null;
}

export function stepLabel(mode: Mode, cond: string, step: string): string {
  if (cond === "orig") return "원본";
  return condsOf(mode).find((c) => c.id === cond)?.steps.find((s) => s.id === step)?.label ?? step;
}

/** '손떨림 강함' 처럼 한 줄로 */
export function stepTitle(mode: Mode, cond: string, step: string): string {
  if (cond === "orig") return "원본 영상";
  const c = condsOf(mode).find((x) => x.id === cond);
  const s = c?.steps.find((x) => x.id === step);
  return s?.weak ?? `${c?.name ?? cond} ${s?.label ?? step}${c?.suffix ?? ""}`;
}

function stat(mode: Mode, cond: string, step: string, items: Item[]): StepStat {
  const es = items.map(errOf).filter((e): e is number => e !== null);
  const stages: Record<string, number> = {};
  for (const i of items) {
    const e = errOf(i);
    if (e !== null && Math.abs(e) <= OK_ERR) continue;
    const first = stagesOf(i).find((x) => x.ok === false)?.name ?? "속도 계산";
    stages[first] = (stages[first] ?? 0) + 1;
  }
  return {
    cond,
    step,
    label: stepLabel(mode, cond, step),
    n: items.length,
    measured: es.length,
    med: median(es.map(Math.abs)),
    errs: es.map((e) => Math.round(e * 1000) / 1000),
    stages,
  };
}

export function summarize(cfg: Config, items: Item[]): Summary {
  const own = items.filter((i) => i.cond !== "orig");
  const es = own.map(errOf).filter((e): e is number => e !== null);
  const steps: StepStat[] = [];
  const orig = items.filter((i) => i.cond === "orig");
  if (orig.length) steps.push(stat(cfg.mode, "orig", "orig", orig));
  for (const c of condsOf(cfg.mode))
    for (const s of c.steps) {
      const g = own.filter((i) => i.cond === c.id && i.step === s.id);
      if (g.length) steps.push(stat(cfg.mode, c.id, s.id, g));
    }
  return { total: own.length, measured: es.length, within: es.filter((e) => Math.abs(e) <= OK_ERR).length, med: median(es.map(Math.abs)), steps };
}

/**
 * 하나도 못 잰 실험 = 측정 프로그램이 Mac 에서 안 돈 것. 실제로 재면 쉬운 조건 몇 개는 늘 측정되므로,
 * 이것을 조건별 '측정 실패' 로 세면 모든 조건이 고칠 것으로 올라온다.
 */
export const isBroken = (s: Summary) => s.steps.length > 0 && s.steps.every((x) => x.measured === 0);

/** 예전에 '완료' 로 저장된, 하나도 못 잰 실험은 실패로 읽는다 */
export const readRun = (r: Run): Run =>
  r.status === "done" && r.summary && isBroken(r.summary) ? { ...r, status: "failed", error: "영상을 하나도 재지 못했습니다. Mac 의 측정 프로그램이 멈췄어요. 조건별 정확도와는 관계없어요." } : r;

/** 하나도 못 쟀을 때 가장 많은 이유 */
export function brokenWhy(items: Item[]): string | null {
  const by = new Map<string, number>();
  for (const i of items) if (i.error) by.set(i.error, (by.get(i.error) ?? 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export type Level = "good" | "mid" | "bad";
export function levelOf(s: StepStat): Level {
  if (s.med === null || s.measured < s.n / 2 || s.med > BAD_ERR) return "bad";
  return s.med > OK_ERR || s.measured < s.n ? "mid" : "good";
}

/** 먼저 고칠 조건: 실패가 있거나 오차가 기준을 넘는 단계. 변형은 원본보다 나빠진 것만 */
export function weakSteps(sum: Summary): StepStat[] {
  const orig = sum.steps.find((s) => s.cond === "orig");
  const score = (s: StepStat) => (s.med ?? 0.3) + (1 - s.measured / Math.max(1, s.n)) * 0.2;
  return sum.steps
    .filter((s) => s.cond !== "orig" && levelOf(s) !== "good" && (!orig || score(s) > score(orig) + 0.02))
    .sort((a, b) => score(b) - score(a))
    .slice(0, 3);
}

export function cleanConfig(b: unknown): Config | null {
  if (!b || typeof b !== "object") return null;
  const s = b as Record<string, unknown>;
  const mode: Mode = s.mode === "degrade" ? "degrade" : "virtual";
  const pick = (v: unknown, ok: string[]) => (Array.isArray(v) ? ok.filter((x) => v.includes(x)) : []);
  const conds = pick(s.conds, condsOf(mode).map((c) => c.id));
  const sources = mode === "degrade" ? pick(s.sources, SOURCES.map((x) => x.id)) : [];
  if (!conds.length || (mode === "degrade" && !sources.length)) return null;
  return { mode, goal: s.goal === "youth" ? "youth" : "adult", conds, sources };
}

/** 설정이 실제로 만드는 단계 (scripts/virtual-lab/lab.py plan 과 같은 순서) */
export function stepsOf(cfg: Pick<Config, "mode" | "conds" | "steps">): { cond: string; step: string }[] {
  return condsOf(cfg.mode)
    .filter((c) => cfg.conds.includes(c.id))
    .flatMap((c) => c.steps.map((s) => ({ cond: c.id, step: s.id })))
    .filter((x) => !cfg.steps || cfg.steps.includes(`${x.cond}-${x.step}`));
}

export function stepCount(cfg: Pick<Config, "mode" | "conds" | "steps">): number {
  return stepsOf(cfg).length;
}
export function totalOf(cfg: Config): number {
  return stepCount(cfg) * (cfg.mode === "virtual" ? KICKS : cfg.sources.length);
}

export function runTitle(r: Pick<Run, "config" | "total" | "from">): string {
  return `${r.config.mode === "virtual" ? "가상 영상" : "기존 영상 변형"} ${r.total}개${r.from ? " 다시 측정" : ""}`;
}
export function condNames(cfg: Config): string {
  return condsOf(cfg.mode)
    .filter((c) => cfg.conds.includes(c.id))
    .map((c) => c.name)
    .join(", ");
}

export type Stage = { ok: boolean | null; name: string; text: string };

/** 어디서 틀렸나: 앱이 거치는 네 단계 */
export function stagesOf(i: Item): Stage[] {
  const out: Stage[] = [];
  const g = i.goalAuto;
  if (g) {
    if (!g.found) out.push({ ok: false, name: "골대 찾기", text: "자동으로 못 찾아 정답 위치로 이어서 측정" });
    else if (!g.used) out.push({ ok: false, name: "골대 찾기", text: "다른 곳을 골대로 봐서 정답 위치로 이어서 측정" });
    else out.push({ ok: (g.errPx ?? 0) <= 8, name: "골대 찾기", text: `모서리 오차 ${(g.errPx ?? 0).toFixed(1)}px` });
  }
  const b = i.ballAuto;
  if (b) {
    const ok = b.found && b.errPx <= 5 && Math.abs(b.sizeErr) <= 8;
    out.push({
      ok,
      name: "공 찾기",
      text: !b.found ? "자동으로 못 맞춰 정답 크기로 이어서 측정" : `중심 오차 ${b.errPx.toFixed(1)}px, 크기 ${b.sizeErr >= 0 ? "+" : "−"}${Math.abs(b.sizeErr).toFixed(0)}%`,
    });
  }
  const t = i.tracking;
  if (t)
    out.push(
      t.n === null
        ? { ok: t.good >= 12, name: "공 따라가기", text: `${t.good}장에서 잡음` }
        : { ok: t.good >= 0.6 * t.n && t.bad <= 2, name: "공 따라가기", text: `${t.n}장 중 ${t.good}장에서 잡음${t.bad ? `, ${t.bad}장은 다른 것을 잡음` : ""}` }
    );
  const e = errOf(i);
  if (e === null) out.push({ ok: false, name: "속도 계산", text: i.error ?? i.app.reasons[0] ?? "측정 실패" });
  else {
    const dd = i.app.distanceM !== null && i.truth.distanceM ? i.app.distanceM - i.truth.distanceM : null;
    const pct = `정답보다 ${Math.abs(e * 100).toFixed(1)}% ${e < 0 ? "느리게" : "빠르게"} 나옴`;
    const byDist = Math.abs(e) > OK_ERR && dd !== null && i.truth.distanceM && Math.abs(dd / i.truth.distanceM) > 0.05 && dd < 0 === e < 0;
    out.push({ ok: Math.abs(e) <= OK_ERR, name: "속도 계산", text: byDist ? `거리를 ${Math.abs(dd).toFixed(1)}m ${dd < 0 ? "짧게" : "길게"} 봐서 속도도 ${e < 0 ? "낮아짐" : "높아짐"}` : pct });
  }
  return out;
}
