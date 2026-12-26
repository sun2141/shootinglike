/**
 * 가상 영상 실험실 자동 진행: 끝난 실험을 보고 다음에 무엇을 잴지 고르고(nextAuto),
 * 결과를 '앱에서 고칠 것' 으로 모은다(findings). 저장은 RefautoState `vlab-auto` 한 줄.
 *
 * 순서: ① 모든 조건을 한 번씩 훑는다 → ② 약한 단계만 다른 킥으로 9번까지 더 재서 확인한다 → 끝.
 * 측정 코드(lib/rearview)가 바뀌면 처음부터 다시 재서 고치기 전과 견준다.
 */
import { isBroken, DEGRADE, KICKS, OK_ERR, SOURCES, VIRTUAL, condsOf, levelOf, median, stepTitle, stepsOf, type Config, type Level, type Mode, type Run, type StepStat } from "./index";

export const AUTO_KEY = "vlab-auto";
/** code = Mac 이 마지막으로 알려 준 측정 코드 */
export type Auto = { on: boolean; since: string | null; code?: string | null; /** 그때 Mac 의 커밋 */ version?: string | null };
export const AUTO_OFF: Auto = { on: false, since: null, code: null };

/** 이만큼 재야 '확인됨' */
export const CONFIRM_KICKS = 9;
const MAX_STEPS = 12;

const virtual = (goal: "adult" | "youth", conds: string[]): Config => ({ mode: "virtual", goal, conds, sources: [] });
const FIRST = ["angle", "dist", "lens", "light"];
/** ① 훑기: 자주 만나는 조건부터 */
export const SWEEP: Config[] = [
  virtual("adult", FIRST),
  virtual("adult", VIRTUAL.map((c) => c.id).filter((id) => !FIRST.includes(id))),
  { mode: "degrade", goal: "adult", conds: DEGRADE.map((c) => c.id), sources: SOURCES.map((s) => s.id) },
  virtual("youth", VIRTUAL.map((c) => c.id).filter((id) => id !== "fps" && id !== "speed")),
];

export const codeOf = (r: Run) => r.code ?? r.version ?? null;
const isOpen = (r: Run) => r.status === "pending" || r.status === "working";
const same = (a: Config, b: Config) =>
  a.mode === b.mode && (a.mode === "degrade" || a.goal === b.goal) && b.conds.every((c) => a.conds.includes(c)) && b.sources.every((s) => a.sources.includes(s)) && !a.steps && !a.round;

/** 실제로 잰 실험. 하나도 못 잰 것은 결과로 세지 않고 다시 잰다 */
const isMeasured = (r: Run) => r.status === "done" && !!r.summary && !isBroken(r.summary);

export type Plan = { config: Config; phase: "sweep" | "confirm" };
export type AutoState = { next: Plan | null; done: number; total: number; stopped: string | null };

/** 이 코드로 다음에 할 실험. 할 게 없으면 next = null. version = 지금 Mac 의 커밋 (모르면 null) */
export function nextAuto(runs: Run[], code: string | null, since: string | null, version: string | null | undefined = null): AutoState {
  const mine = runs.filter((r) => code !== null && codeOf(r) === code);
  const done = mine.filter(isMeasured);
  const left = SWEEP.filter((s) => !done.some((r) => same(r.config, s)));
  const base = { done: SWEEP.length - left.length, total: SWEEP.length, stopped: null };
  // Mac 문제(node 없음 등)로 실패했으면 같은 실험을 끝없이 만들지 않는다. 껐다 켜거나 Mac 의 코드가 바뀌면 다시 해 본다
  const failed = runs.find((r) => r.auto && r.status === "failed" && since !== null && r.createdAt >= since && !(version && r.version && r.version !== version));
  if (failed) return { ...base, next: null, stopped: failed.error ?? "Mac에서 실패했습니다." };
  if (left.length) return { ...base, next: { config: left[0], phase: "sweep" } };

  for (const goal of ["adult", "youth"] as const) {
    const own = latest(done.filter((r) => r.config.mode === "virtual" && r.config.goal === goal));
    const weak = merge(own).filter((s) => s.n < CONFIRM_KICKS && levelOf(s) !== "good");
    if (!weak.length) continue;
    // 같은 단계를 이미 잰 묶음 다음 번호. 단계마다 다르면 가장 적게 잰 것부터
    const rounds = (s: StepStat) =>
      1 + Math.max(...own.filter((r) => stepsOf(r.config).some((x) => x.cond === s.cond && x.step === s.step)).map((r) => r.config.round ?? 0));
    const round = Math.min(...weak.map(rounds));
    const steps = weak.filter((s) => rounds(s) === round).slice(0, MAX_STEPS).map((s) => `${s.cond}-${s.step}`);
    const conds = [...new Set(steps.map((s) => s.slice(0, s.indexOf("-"))))];
    return { ...base, next: { config: { mode: "virtual", goal, conds, sources: [], steps, round }, phase: "confirm" } };
  }
  return { ...base, next: null };
}

/** 여러 실험의 같은 단계를 합친다 */
function merge(runs: Run[]): StepStat[] {
  const by = new Map<string, StepStat>();
  for (const r of runs)
    for (const s of r.summary?.steps ?? []) {
      const k = `${s.cond}-${s.step}`;
      const o = by.get(k);
      const errs = [...(o?.errs ?? []), ...(s.errs ?? [])];
      const stages = { ...(o?.stages ?? {}) };
      for (const [name, n] of Object.entries(s.stages ?? {})) stages[name] = (stages[name] ?? 0) + n;
      by.set(k, { ...s, n: (o?.n ?? 0) + s.n, measured: (o?.measured ?? 0) + s.measured, errs, stages, med: errs.length ? median(errs.map(Math.abs)) : s.med });
    }
  return [...by.values()];
}

/** 같은 실험을 다시 잰 것까지 두 번 세지 않게: 같은 코드·같은 설정이면 마지막 것만 */
function latest(runs: Run[]): Run[] {
  const by = new Map<string, Run>();
  for (const r of [...runs].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))) {
    const c = r.config;
    by.set(JSON.stringify([c.mode, c.goal, c.conds, c.sources, c.steps ?? null, c.round ?? 0]), r);
  }
  return [...by.values()];
}

/** 막힌 단계 → 앱에서 볼 곳 */
const WHERE: Record<string, { what: string; file: string }> = {
  "골대 찾기": { what: "골대 자동 찾기", file: "lib/rearview/goal-detect.ts" },
  "공 찾기": { what: "멈춘 공의 크기와 중심 맞추기", file: "lib/rearview/track.ts (fitTappedBall)" },
  "공 따라가기": { what: "날아가는 공 따라가기", file: "lib/rearview/track.ts (BallTracker)" },
  "속도 계산": { what: "카메라 맞추기와 속도 계산", file: "lib/rearview/calibrate.ts, physics.ts" },
};

export type Finding = {
  key: string;
  mode: Mode;
  cond: string;
  step: string;
  title: string;
  level: Level;
  status: "fixed" | "confirmed" | "checking";
  now: StepStat;
  before: StepStat | null;
  /** 속도가 한쪽으로 치우치면 그 방향 */
  bias: number | null;
  what: string;
  file: string;
  /** 가장 최근 실험 (자세히 보기) */
  runId: string;
};
export type Findings = { code: string | null; prev: string | null; list: Finding[]; good: number; total: number };

const score = (s: StepStat) => (s.med ?? 0.3) + (1 - s.measured / Math.max(1, s.n)) * 0.2;

/** 끝난 실험 전부 → 지금 코드에서 고칠 것 · 고쳐진 것 */
export function findings(runs: Run[], current?: string | null): Findings {
  const done = runs.filter(isMeasured).sort((a, b) => ((a.doneAt ?? a.createdAt) < (b.doneAt ?? b.createdAt) ? 1 : -1));
  const code = current && done.some((r) => codeOf(r) === current) ? current : done.length ? codeOf(done[0]) : null;
  const prev = done.map(codeOf).find((c) => c !== code) ?? null;
  const list: Finding[] = [];
  let good = 0;
  let total = 0;
  for (const mode of ["virtual", "degrade"] as const) {
    const pick = (c: string | null) => latest(done.filter((r) => codeOf(r) === c && r.config.mode === mode));
    const nowRuns = pick(code);
    const now = merge(nowRuns);
    const old = prev === null ? [] : merge(pick(prev));
    const orig = now.find((s) => s.cond === "orig");
    for (const s of now) {
      if (s.cond === "orig") continue;
      total++;
      const before = old.find((o) => o.cond === s.cond && o.step === s.step) ?? null;
      const lv = levelOf(s);
      const isWeak = lv !== "good" && (!orig || score(s) > score(orig) + 0.02);
      if (!isWeak) good++;
      const fixed = !isWeak && before !== null && levelOf(before) !== "good" && score(before) > score(s) + 0.02;
      if (!isWeak && !fixed) continue;
      const stages = Object.entries((isWeak ? s : before!).stages ?? {}).sort((a, b) => b[1] - a[1]);
      const at = WHERE[stages[0]?.[0] ?? "속도 계산"] ?? WHERE["속도 계산"];
      const errs = s.errs ?? [];
      const up = errs.filter((e) => e > 0).length;
      list.push({
        key: `${mode}-${s.cond}-${s.step}`,
        mode,
        cond: s.cond,
        step: s.step,
        title: `${stepTitle(mode, s.cond, s.step)}${mode === "degrade" ? " (기존 영상)" : ""}`,
        level: lv,
        status: fixed ? "fixed" : mode === "degrade" || s.n >= CONFIRM_KICKS ? "confirmed" : "checking",
        now: s,
        before,
        bias: isWeak && errs.length >= 3 && (up >= 0.8 * errs.length || up <= 0.2 * errs.length) ? median(errs) : null,
        what: at.what,
        file: at.file,
        runId: nowRuns.filter((r) => r.summary!.steps.some((x) => x.cond === s.cond && x.step === s.step)).at(-1)!.id,
      });
    }
  }
  list.sort((a, b) => score(b.now) - score(a.now));
  return { code, prev, list, good, total };
}

const p1 = (x: number | null) => (x === null ? "측정 안 됨" : `${(x * 100).toFixed(1)}%`);

/** 킥 결과 한 줄 */
export function evidence(f: Finding): string {
  const s = f.now;
  const parts = [`킥 ${s.n}개`, s.med === null ? null : `속도 오차 ${p1(s.med)}`, s.measured < s.n ? `측정 실패 ${s.n - s.measured}개` : null, f.bias === null ? null : `${f.bias > 0 ? "빠르게" : "느리게"} 나옴`];
  return parts.filter(Boolean).join(", ");
}

/** Claude·Codex 에게 그대로 붙여 넣을 작업 내용 */
export function workOrder(d: Findings): string {
  const todo = d.list.filter((f) => f.status !== "fixed");
  return [
    "킥도사 프리킥 측정에서 아래 조건을 고쳐 주세요.",
    `근거: 가상 영상 실험실 (/admin/lab), 측정 코드 ${d.code ?? "-"}`,
    "",
    ...todo.map((f, i) => `${i + 1}. ${f.title}: ${evidence(f)}. 볼 곳: ${f.what} (${f.file})${f.status === "checking" ? " [킥이 적어 아직 확인 중]" : ""}`),
    "",
    "지킬 것",
    "- 고친 뒤 npm run rv:suite -- <케이스 폴더> 로 실제 영상 회귀를 확인한다. 가상 영상만 좋아지고 실제 영상이 나빠지면 넣지 않는다.",
    "- 가상 영상 숫자에 맞춘 보정값을 넣지 말고 원인을 고친다.",
    "- 배포 전에 사용자에게 묻는다. 배포 후 Mac 에서 git pull 하면 실험실이 같은 영상으로 다시 재서 전후를 보여 준다.",
  ].join("\n");
}

export function planText(cfg: Config): string {
  return cfg.steps
    ? cfg.steps.map((x) => stepTitle(cfg.mode, x.slice(0, x.indexOf("-")), x.slice(x.indexOf("-") + 1))).join(", ")
    : condsOf(cfg.mode).filter((c) => cfg.conds.includes(c.id)).map((c) => c.name).join(", ");
}

export const openRuns = (runs: Run[]) => runs.filter(isOpen);
export const kicksText = (cfg: Config) => (cfg.mode === "virtual" ? `킥 ${(cfg.round ?? 0) * KICKS + 1}~${((cfg.round ?? 0) + 1) * KICKS}번` : `원본 ${cfg.sources.length}개`);

/** 자동 진행이 지금 무엇을 하는지 한 줄 (실험실 화면과 관리자 첫 화면이 같이 쓴다) */
export function autoLine(runs: Run[], auto: Auto): { line: string; sub: string | null; tone: "on" | "off" | "stopped" | "done"; done: number; total: number; confirming: boolean } {
  const st = nextAuto(runs, auto.code ?? null, auto.since, auto.version);
  const now = openRuns(runs).at(-1);
  const base = { done: st.done, total: st.total, confirming: !!st.next, sub: null };
  if (now) {
    const line = now.config.steps ? "약한 조건을 다른 킥으로 더 재는 중" : now.status === "pending" ? "Mac이 가져가기를 기다리는 중" : "Mac이 재는 중";
    return { ...base, tone: "on", line, sub: `${planText(now.config)} (${kicksText(now.config)})` };
  }
  if (!auto.on) return { ...base, tone: "off", line: "켜 두면 조건을 알아서 골라 끝까지 이어서 재요." };
  if (st.stopped) return { ...base, tone: "stopped", line: "Mac에서 문제가 생겨 멈췄어요. Mac에서 새 코드를 받으면 다시 시작하고, 껐다 켜도 다시 해 봐요.", sub: st.stopped };
  if (auto.code && !st.next) return { ...base, tone: "done", line: "지금 측정 코드로 잴 것은 다 쟀어요. 코드가 바뀌면 같은 영상으로 다시 재요." };
  return { ...base, tone: "on", line: "30분 안에 이어서 재요 (Mac과 SD카드 필요)." };
}

/** 측정 코드 판 하나의 성적 (모든 판이 똑같이 잰 조건만 모아서) */
export type CodeScore = { code: string; at: string; med: number; within: number; measured: number; n: number };
/**
 * 측정 코드가 바뀔 때마다 나아졌는지. 판마다 잰 조건이 달라 그대로 견주면 틀리므로,
 * 첫 훑기(킥 1~3번)에서 고른 판들이 모두 잰 조건만 센다. 지금 판이 아직 절반도 못 쟀으면 뺀다.
 */
export function codeHistory(runs: Run[], max = 5): { list: CodeScore[]; conditions: number } {
  const by = new Map<string, { at: string; steps: Map<string, StepStat> }>();
  const first = runs.filter((x) => isMeasured(x) && !x.config.round && codeOf(x)).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  for (const r of first) {
    const code = codeOf(r)!;
    const o = by.get(code) ?? { at: r.doneAt ?? r.createdAt, steps: new Map<string, StepStat>() };
    if ((r.doneAt ?? r.createdAt) > o.at) o.at = r.doneAt ?? r.createdAt;
    for (const s of r.summary!.steps) if (s.cond !== "orig" && s.errs) o.steps.set(`${r.config.mode}-${r.config.mode === "virtual" ? r.config.goal : ""}-${s.cond}-${s.step}`, s);
    by.set(code, o);
  }
  const most = Math.max(0, ...[...by.values()].map((o) => o.steps.size));
  const codes = [...by].filter(([, o]) => o.steps.size >= 0.5 * most && o.steps.size > 0).sort((a, b) => (a[1].at < b[1].at ? -1 : 1)).slice(-max);
  const shared = codes.length ? [...codes[0][1].steps.keys()].filter((k) => codes.every(([, o]) => o.steps.has(k))) : [];
  const list = codes.flatMap(([code, o]): CodeScore[] => {
    const ss = shared.map((k) => o.steps.get(k)!);
    const errs = ss.flatMap((s) => s.errs ?? []).map(Math.abs);
    const med = median(errs);
    return med === null ? [] : [{ code, at: o.at, med, within: errs.filter((e) => e <= OK_ERR).length, measured: errs.length, n: ss.reduce((a, s) => a + s.n, 0) }];
  });
  return { list, conditions: shared.length };
}
