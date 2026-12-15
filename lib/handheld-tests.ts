/**
 * 손촬영 테스트 체크리스트 (/admin/handheld).
 *
 * 폰을 손에 들고 찍어도 측정이 믿을 만한지 알아보려고, 어떤 구도·방법으로 찍어 볼지를 항목으로 정해 두고
 * 영상이 올라올 때마다(Mac 워커 → /api/admin/refauto/sync) 영상의 특징으로 맞는 항목에 자동으로 넣는다.
 * 분류는 DB 에 따로 저장하지 않고 열 때마다 계산한다 — 규칙을 고치면 지난 영상도 바로 다시 나뉜다.
 * 사람이 고친 것(이 항목 아님 / 이 항목에 넣기 / 손으로 체크)만 RefautoState 'handheld_tests' 에 둔다.
 *
 * 영상 특징은 Mac 워커가 올린다 (scripts/refauto/cloud.py view_of · shot_at):
 *   data.camera_motion_px  킥 앞뒤 화면 흔들림(px) — 4px 넘으면 손으로 든 영상
 *   data.view.angle        슛 방향과 '폰→공' 방향 사이 각 (0 = 공 바로 뒤, 90 = 옆)
 *   data.view.dist / cam_h 폰~공 수평 거리, 폰 높이 (m)
 *   data.view.fov          가로 화각 (줌 판별: 1배 ≈ 65~75°, 2배 ≈ 40°, 0.5배 ≈ 110°)
 *   data.view.goal         full | partial | none
 *   info.fps / width / height / rotate / shot_at(촬영 시각)
 */

export const HANDHELD_STATE_KEY = "handheld_tests";
/** 이 시각 뒤에 올라온 영상만 센다 (예전 영상은 화면에서 '예전 영상 포함'을 켜면 함께) */
export const HANDHELD_SINCE = "2026-12-16T00:00:00+09:00";
/** 삼각대 폰과 손 폰의 촬영 시작 시각이 이 안이면 같은 킥을 함께 찍은 짝으로 본다 */
const PAIR_WINDOW_S = 120;
/** 손촬영이 '잘 됨'이려면 기준(삼각대·레이더)과 속도 차이가 이 안 */
export const OK_ERR = 0.07;

export type Features = {
  videoId: string;
  file: string;
  createdAt: string;
  shotAt: string | null;
  kick: number | null;
  status: string | null; // 대표 킥 판정
  speed: number | null;
  reason: string | null;
  handheld: boolean | null;
  motion: number | null;
  fps: number | null;
  portrait: boolean | null;
  angle: number | null;
  dist: number | null;
  distFromBall: boolean; // 거리를 공 크기로 어림했으면 true
  camH: number | null;
  fov: number | null;
  goal: "full" | "partial" | "none" | null;
  measured: boolean; // 속도가 나왔고 판정이 확정·추정·수동 확정
  ref: { kmh: number; from: "tripod" | "radar"; file?: string } | null; // 비교 기준
  err: number | null; // 측정/기준 − 1
  overlayImageId: string | null;
};

type Rule = (f: Features) => boolean;
/** 항목별 촬영 그림 값 (components/admin/HandheldDiagram.tsx) */
export type Diagram = {
  angle: number; // 0 = 공 바로 뒤, 90 = 옆
  dist: number; // 폰~공 (m)
  hold: "tripod" | "two" | "one" | "pan";
  height?: "low" | "chest" | "high";
  goal: "full" | "partial" | "none";
  portrait?: boolean;
  zoom?: 0.5 | 1 | 2;
  fps?: string;
  pair?: boolean;
  env?: "dusk" | "busy";
};
export type Item = {
  id: string;
  group: string;
  title: string;
  how: string; // 찍는 법
  why: string; // 왜 해 보는지
  target: number;
  rule?: Rule; // 없으면 손으로 체크하는 항목
  diagram: Diagram;
};
const BASE: Diagram = { angle: 38, dist: 6, hold: "two", height: "chest", goal: "full" };

const hand: Rule = (f) => f.handheld === true;
const between = (x: number | null, lo: number, hi: number) => x !== null && x >= lo && x < hi;

export const GROUPS = [
  { id: "base", title: "① 기준부터", desc: "손촬영 결과를 맞춰 볼 기준. 가장 먼저 해 주세요." },
  { id: "shake", title: "② 손 흔들림", desc: "같은 자리에서 잡는 방법만 바꿔 봅니다." },
  { id: "pos", title: "③ 서는 자리·거리·높이", desc: "모두 손으로 들고. 나머지 조건은 기본(60fps·가로·1배)." },
  { id: "goal", title: "④ 골대가 보이는 정도", desc: "골대가 잘려도 재는지 봅니다." },
  { id: "set", title: "⑤ 폰 카메라 설정", desc: "자리는 기본 구도, 설정만 바꿔 봅니다." },
  { id: "env", title: "⑥ 환경 (손으로 체크)", desc: "영상으로 자동 구별이 안 되는 조건입니다." },
] as const;

export const ITEMS: Item[] = [
  {
    id: "base-tripod",
    diagram: { ...BASE, hold: "tripod" },
    group: "base",
    title: "삼각대 기준 영상",
    how: "삼각대(또는 벽·가방 위에 고정)로 공 뒤 대각선 30~45°, 공에서 5~8m, 가슴 높이, 60fps 가로, 골대 전체가 보이게.",
    why: "흔들림 없는 같은 구도의 결과가 있어야 손촬영이 얼마나 틀리는지 비교할 수 있어요.",
    target: 3,
    rule: (f) => f.handheld === false && between(f.angle, 20, 60) && between(f.dist, 4, 10),
  },
  {
    id: "pair",
    diagram: { ...BASE, pair: true },
    group: "base",
    title: "삼각대 + 손촬영 동시에",
    how: "폰 두 대로 같은 킥을 동시에: 한 대는 삼각대 기준 자리, 한 대는 손에 들고 바로 옆에서. 두 폰 모두 촬영 시각이 남아 있으면 자동으로 짝을 찾아요.",
    why: "스피드건 없이 손촬영의 오차를 바로 알 수 있는 유일한 방법이에요. 이 짝이 쌓일수록 아래 항목의 '오차'가 채워져요.",
    target: 5,
    rule: (f) => hand(f) && f.ref?.from === "tripod",
  },
  {
    id: "shake-steady",
    diagram: { ...BASE },
    group: "shake",
    title: "두 손으로 꽉 잡기",
    how: "두 손으로 잡고 팔꿈치를 몸에 붙인 채 숨을 멈추고 찍기. 공을 따라가지 말고 화면을 고정.",
    why: "사용자에게 안내할 '가장 좋은 손촬영'이 어느 정도까지 되는지 봐요.",
    target: 3,
    rule: (f) => hand(f) && between(f.motion, 4, 15),
  },
  {
    id: "shake-casual",
    diagram: { ...BASE, hold: "one" },
    group: "shake",
    title: "한 손으로 편하게",
    how: "한 손으로 평소처럼 들고 찍기 (일반 사용자가 실제로 찍는 방식).",
    why: "안내를 안 읽은 사용자 영상이 대부분 이렇게 들어와요.",
    target: 3,
    rule: (f) => hand(f) && between(f.motion, 15, 60),
  },
  {
    id: "shake-pan",
    diagram: { ...BASE, hold: "pan" },
    group: "shake",
    title: "공을 따라 폰 돌리기",
    how: "킥 뒤에 날아가는 공을 화면으로 따라가며 찍기.",
    why: "실패한다면 '공을 따라가지 마세요' 안내가 꼭 필요하다는 근거가 돼요.",
    target: 3,
    rule: (f) => hand(f) && f.motion !== null && f.motion >= 60,
  },
  {
    id: "pos-diag",
    diagram: { ...BASE },
    group: "pos",
    title: "기본 구도: 대각선 뒤 5~8m",
    how: "공 뒤 대각선 30~45°, 공에서 5~8m, 가슴 높이. 킥하는 사람 반대쪽에 서기.",
    why: "앱이 안내하는 기본 구도라 손촬영에서도 이게 제일 잘 돼야 해요.",
    target: 3,
    rule: (f) => hand(f) && between(f.angle, 20, 60) && between(f.dist, 4, 10),
  },
  {
    id: "pos-behind",
    diagram: { ...BASE, angle: 5, dist: 5 },
    group: "pos",
    title: "공 바로 뒤",
    how: "슛 방향과 거의 일직선(20° 안)으로 공 뒤에 서기.",
    why: "공이 화면 안쪽으로만 날아가 거리 변화가 작게 보여요. 깊이를 잘 재는지 봐요.",
    target: 3,
    rule: (f) => hand(f) && f.angle !== null && f.angle < 20,
  },
  {
    id: "pos-side",
    diagram: { ...BASE, angle: 90, dist: 6 },
    group: "pos",
    title: "옆에서",
    how: "공 옆 60~110° (슛 방향과 거의 직각) 3~10m에서 찍기.",
    why: "구속 측정(옆에서 찍기)과 같은 구도라 두 측정 방식을 비교할 수 있어요.",
    target: 3,
    rule: (f) => hand(f) && between(f.angle, 60, 120),
  },
  {
    id: "pos-near",
    diagram: { ...BASE, angle: 25, dist: 2, goal: "partial" },
    group: "pos",
    title: "공 가까이 (1~3m)",
    how: "공 바로 뒤 1~3m에서 찍기 (혼자 연습할 때 폰을 가까이 두는 경우).",
    why: "공이 차인 직후 화면에서 크게 작아지며 빨리 빠져요. 가까운 공 추적이 잘 되는지 봐요.",
    target: 3,
    rule: (f) => hand(f) && f.dist !== null && f.dist < 3.5,
  },
  {
    id: "pos-far",
    diagram: { ...BASE, dist: 13 },
    group: "pos",
    title: "멀리서 (10m 이상)",
    how: "공에서 10m 넘게 떨어져 찍기 (1배 줌 그대로).",
    why: "공이 작게 보여 놓치기 쉬워요. 몇 m까지 되는지 한계를 찾아요.",
    target: 3,
    rule: (f) => hand(f) && f.dist !== null && f.dist >= 10,
  },
  {
    id: "pos-low",
    diagram: { ...BASE, height: "low" },
    group: "pos",
    title: "낮게 (무릎 높이)",
    how: "쪼그려 앉아 폰을 무릎 높이(0.7m 아래)에 두고 찍기.",
    why: "낮으면 땅과 골대가 겹쳐 보여 카메라 보정이 흔들릴 수 있어요.",
    target: 3,
    rule: (f) => hand(f) && f.camH !== null && f.camH < 0.7,
  },
  {
    id: "pos-high",
    diagram: { ...BASE, height: "high" },
    group: "pos",
    title: "높게 (머리 위로 들기)",
    how: "폰을 머리 위(1.7m 이상)로 들어 내려다보며 찍기.",
    why: "공 궤적이 화면에서 더 길게 보여 오히려 나을 수도 있어요.",
    target: 3,
    rule: (f) => hand(f) && f.camH !== null && f.camH >= 1.7,
  },
  {
    id: "goal-full",
    diagram: { ...BASE },
    group: "goal",
    title: "골대 전체가 보이게",
    how: "골대 두 기둥과 크로스바가 다 화면 안에 들어오게.",
    why: "골대로 화면 크기를 맞추는 가장 정확한 경우예요.",
    target: 3,
    rule: (f) => hand(f) && f.goal === "full",
  },
  {
    id: "goal-partial",
    diagram: { ...BASE, dist: 4, goal: "partial" },
    group: "goal",
    title: "골대 일부만",
    how: "골대 한쪽 기둥과 크로스바 일부만 보이게 (가까이 서면 자연히 잘려요).",
    why: "사용자 영상에서 가장 흔한 경우예요.",
    target: 3,
    rule: (f) => hand(f) && f.goal === "partial",
  },
  {
    id: "goal-none",
    diagram: { ...BASE, goal: "none" },
    group: "goal",
    title: "골대 없이",
    how: "골대가 안 보이게 (벽·빈 운동장으로 차기). 공 크기로만 재요.",
    why: "골대 없는 연습장에서도 되는지 봐요.",
    target: 3,
    rule: (f) => hand(f) && f.goal === "none",
  },
  {
    id: "set-30",
    diagram: { ...BASE, fps: "30fps" },
    group: "set",
    title: "30fps (기본 카메라 설정)",
    how: "카메라 설정을 30fps로 두고 기본 구도에서 찍기.",
    why: "삼각대에서는 60fps와 1.5% 안이었지만 4개 중 1개가 공을 놓쳤어요. 손으로 들면 더 놓치는지 봐요.",
    target: 3,
    rule: (f) => hand(f) && f.fps !== null && f.fps < 40,
  },
  {
    id: "set-slomo",
    diagram: { ...BASE, fps: "120·240fps" },
    group: "set",
    title: "슬로모션 (120·240fps)",
    how: "카메라의 슬로모션으로 찍기.",
    why: "프레임이 많아 흔들림을 더 잘 펼 수 있는지 봐요.",
    target: 3,
    rule: (f) => hand(f) && f.fps !== null && f.fps >= 100,
  },
  {
    id: "set-portrait",
    diagram: { ...BASE, portrait: true },
    group: "set",
    title: "세로로 들고",
    how: "폰을 세로로 든 채 찍기 (가장 흔한 실수).",
    why: "가로 폭이 좁아 공이 금방 화면 밖으로 나가요.",
    target: 3,
    rule: (f) => hand(f) && f.portrait === true,
  },
  {
    id: "set-zoom",
    diagram: { ...BASE, dist: 12, zoom: 2 },
    group: "set",
    title: "2배 줌",
    how: "멀리서 2배 줌으로 당겨 찍기.",
    why: "화각이 좁아 작은 흔들림도 크게 보여요.",
    target: 3,
    rule: (f) => hand(f) && f.fov !== null && f.fov < 50,
  },
  {
    id: "set-wide",
    diagram: { ...BASE, dist: 3, zoom: 0.5 },
    group: "set",
    title: "0.5배 광각",
    how: "가까이에서 0.5배 광각으로 찍기.",
    why: "가장자리가 휘어 보여(왜곡) 거리 계산이 틀어질 수 있어요.",
    target: 3,
    rule: (f) => hand(f) && f.fov !== null && f.fov > 95,
  },
  {
    id: "env-dusk",
    diagram: { ...BASE, env: "dusk" },
    group: "env",
    title: "해 질 녘·조명 아래",
    how: "어두워질 때나 야간 조명 아래에서 기본 구도로 찍기. 찍고 나서 여기 체크.",
    why: "어두우면 셔터가 느려져 공이 번져 보여요.",
    target: 3,
  },
  {
    id: "env-busy",
    diagram: { ...BASE, env: "busy" },
    group: "env",
    title: "뒤에서 사람·나무가 움직일 때",
    how: "공 뒤 배경에 사람이 지나가거나 나무가 흔들리는 날 찍기. 찍고 나서 여기 체크.",
    why: "움직이는 배경을 공으로 착각하는지 봐요.",
    target: 3,
  },
];

// ---------------------------------------------------------------- 영상 → 특징

type KickRow = {
  kick: number;
  status: string;
  speedKmh: number | null;
  reasons: unknown;
  data: unknown;
  overlayImageId: string | null;
};
export type VideoRow = {
  id: string;
  file: string;
  status: string;
  reason: string | null;
  info: unknown;
  createdAt: Date | string;
  kicks: KickRow[];
};

const RANK: Record<string, number> = { A: 0, manual: 1, B: 2, review: 3, auto_excluded: 4, not_measurable: 5, rejected: 6 };
const MEASURED = new Set(["A", "B", "manual"]);

function n(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** 영상 하나의 대표 킥(가장 좋은 판정)으로 특징을 만든다 */
export function featuresOf(v: VideoRow): Features {
  const info = (v.info ?? {}) as Record<string, unknown>;
  const k = [...v.kicks].sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9) || a.kick - b.kick)[0];
  const d = ((k?.data ?? {}) as Record<string, unknown>) || {};
  const view = ((d.view ?? {}) as Record<string, unknown>) || {};
  const motion = n(d.camera_motion_px);
  const w = n(info.width);
  const h = n(info.height);
  const rot = Math.abs(n(info.rotate) ?? 0) % 180 === 90;
  const portrait = w && h ? (rot ? w > h : h > w) : null;
  const measured = !!k && MEASURED.has(k.status) && k.speedKmh !== null;
  // 구도(각도·거리·높이)는 계산이 된 킥만 믿는다. '확인 필요'도 값이 그럴듯하면 쓴다 (손촬영은 확인 필요가 많다)
  let angle = n(view.angle);
  let dist = n(view.dist);
  let camH = n(view.cam_h);
  const plausible = dist !== null && dist < 40 && camH !== null && camH > 0.1 && camH < 3.5;
  if (!k || !(MEASURED.has(k.status) || ((k.status === "review" || k.status === "auto_excluded") && plausible))) {
    angle = dist = camH = null;
  }
  // 거리를 못 구했으면 공 크기로 어림 (5호 공 22cm, 화각을 모르면 1배 렌즈 70°)
  let distFromBall = false;
  const ballPx = n(d.ball_px);
  const coordW = n(d.coord_w) ?? (w && h ? Math.max(w, h) : null);
  const fov = n(view.fov);
  if (dist === null && ballPx && coordW) {
    const fpx = coordW / 2 / Math.tan((((fov ?? 70) / 2) * Math.PI) / 180);
    dist = Math.round(((0.22 * fpx) / ballPx) * 10) / 10;
    distFromBall = true;
  }
  const goal = view.goal === "full" || view.goal === "partial" || view.goal === "none" ? view.goal : null;
  const truth = (d.truth ?? null) as { kmh?: number; device?: string } | null;
  const radar = truth && typeof truth.kmh === "number" && (truth.device === "radar" || truth.device === "tracking") ? truth.kmh : null;
  const reasons = Array.isArray(k?.reasons) ? (k.reasons as unknown[]).filter((x) => typeof x === "string") : [];
  return {
    videoId: v.id,
    file: v.file,
    createdAt: new Date(v.createdAt).toISOString(),
    shotAt: typeof info.shot_at === "string" ? info.shot_at : null,
    kick: k?.kick ?? null,
    status: k?.status ?? null,
    speed: k?.speedKmh ?? null,
    reason: (reasons[0] as string | undefined) ?? v.reason ?? null,
    handheld: motion === null ? null : motion > 4,
    motion,
    fps: n(info.fps),
    portrait,
    angle,
    dist,
    distFromBall,
    camH,
    fov,
    goal,
    measured,
    ref: radar ? { kmh: radar, from: "radar" } : null,
    err: null,
    overlayImageId: k?.overlayImageId ?? null,
  };
}

/** 삼각대(흔들림 없음·확정) 영상과 촬영 시각이 가까운 손촬영 영상을 짝지어 기준 속도를 붙인다 */
function pairUp(fs: Features[]) {
  const tripods = fs.filter((f) => f.handheld === false && f.shotAt && f.measured && (f.status === "A" || f.status === "manual"));
  for (const f of fs) {
    if (f.handheld !== true || !f.shotAt) continue;
    const t = new Date(f.shotAt).getTime();
    if (!Number.isFinite(t)) continue;
    let best: Features | null = null;
    let gap = Infinity;
    for (const p of tripods) {
      const g = Math.abs(new Date(p.shotAt as string).getTime() - t) / 1000;
      if (g <= PAIR_WINDOW_S && g < gap) {
        best = p;
        gap = g;
      }
    }
    if (best && best.speed && !f.ref) f.ref = { kmh: best.speed, from: "tripod", file: best.file };
  }
  for (const f of fs) if (f.ref && f.speed && f.measured) f.err = f.speed / f.ref.kmh - 1;
}

export type Overrides = {
  done?: Record<string, boolean>; // 손으로 체크한 항목
  add?: Record<string, string[]>; // videoId → 넣은 항목
  remove?: Record<string, string[]>; // videoId → 뺀 항목
};

export type ItemResult = {
  id: string;
  count: number;
  measured: number; // 속도가 나온 영상
  ok: number; // 기준이 있고 오차 7% 안
  withRef: number;
  medianAbsErr: number | null;
  videos: string[]; // videoId
  done: boolean;
  verdict: "todo" | "doing" | "good" | "mixed" | "bad";
  manualDone: boolean;
};

export function classify(videos: VideoRow[], ov: Overrides, opts: { includeOld?: boolean } = {}) {
  const since = new Date(HANDHELD_SINCE).getTime();
  const fs = videos
    .filter((v) => !v.file.startsWith("yt_") && !((v.info ?? {}) as Record<string, unknown>).source)
    .map(featuresOf)
    .filter((f) => opts.includeOld || new Date(f.createdAt).getTime() >= since);
  pairUp(fs);
  const byItem = new Map<string, Features[]>(ITEMS.map((i) => [i.id, []]));
  const placed = new Set<string>();
  for (const f of fs) {
    const rm = new Set(ov.remove?.[f.videoId] ?? []);
    const add = new Set(ov.add?.[f.videoId] ?? []);
    for (const it of ITEMS) {
      const hit = (it.rule?.(f) && !rm.has(it.id)) || add.has(it.id);
      if (hit) {
        byItem.get(it.id)!.push(f);
        placed.add(f.videoId);
      }
    }
  }
  const results: ItemResult[] = ITEMS.map((it) => {
    const list = byItem.get(it.id) ?? [];
    const measured = list.filter((f) => f.measured).length;
    const refd = list.filter((f) => f.err !== null);
    const ok = refd.filter((f) => Math.abs(f.err as number) <= OK_ERR).length;
    const abs = refd.map((f) => Math.abs(f.err as number)).sort((a, b) => a - b);
    const med = abs.length ? (abs[Math.floor((abs.length - 1) / 2)] + abs[Math.ceil((abs.length - 1) / 2)]) / 2 : null;
    const manualDone = !!ov.done?.[it.id];
    const done = manualDone || list.length >= it.target;
    // 판정: 기준이 있으면 오차로, 없으면 측정 성공률로
    const rate = refd.length >= 2 ? ok / refd.length : list.length ? measured / list.length : 0;
    const verdict: ItemResult["verdict"] = !list.length
      ? manualDone
        ? "good"
        : "todo"
      : list.length < it.target && !manualDone
        ? "doing"
        : rate >= 0.67
          ? "good"
          : rate >= 0.34
            ? "mixed"
            : "bad";
    return {
      id: it.id,
      count: list.length,
      measured,
      ok,
      withRef: refd.length,
      medianAbsErr: med,
      videos: list.map((f) => f.videoId),
      done,
      verdict,
      manualDone,
    };
  });
  const unplaced = fs.filter((f) => !placed.has(f.videoId)).map((f) => f.videoId);
  return { features: fs, results, unplaced };
}
