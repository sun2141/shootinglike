/**
 * 프리킥 측정 회귀 검사 — cases.json 의 모든 케이스를 앱과 같은 코드(lib/rearview)로 돌리고 표로 보여 준다.
 *
 *   npm run rv:suite -- <케이스 폴더> [--only=글자] [--update-baseline] [--no-sim]
 *
 * <케이스 폴더>: cases.json 의 video 경로가 기준으로 삼는 폴더 (클라우드: /mnt/project-files).
 * 판정
 *   통과  : 측정됨 + 기준값(baseline) 대비 3% 안 (기준값이 없으면 측정만 되면 통과)
 *   바뀜  : 측정은 됐지만 기준값과 3% 넘게 다름 — 좋아졌는지 정답 열로 확인하고 --update-baseline
 *   실패  : 측정 실패 (기준값이 측정됨이었으면 회귀)
 *   정답 열: 실제 속도(또는 직접 확인한 궤적 범위) 대비 오차. 15% 넘으면 ⚠
 * 가상 영상(sim.ts)은 추적기만: 20점 이상 + 위치 오차 4px 안이면 통과.
 * 영상은 긴 변 1920 이하로, fps 가 있으면 그 fps 로 다시 인코딩해 임시 폴더에 둔다.
 * 끝나면 회귀가 하나라도 있으면 종료 코드 1.
 * 필요: ffmpeg/ffprobe
 */
import { execFileSync } from "child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { analyzeRearview } from "../../lib/rearview/analyze";
import { goalInput, type GoalMode, type Pt } from "../../lib/rearview/goal-taps";
import { NodeSource, probe } from "./node-source";
import { SIM_CASES, runSim } from "./sim";

type Case = {
  id: string;
  video: string;
  fps?: number;
  tags: string[];
  tap: number;
  goal: { pts: (Pt | null)[]; modes: GoalMode[] };
  ball: [number, number, number];
  goalKind?: "adult" | "youth";
  truth?: { speedKmh?: number; speedRange?: [number, number]; source?: string };
  baseline?: { grade: string; speedKmh: number | null; date: string };
  /** 공이 벽(더미)에 맞아 재면 안 되는 영상: 그 이유로 실패해야 통과 */
  wall?: boolean;
  note?: string;
};

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(here, "cases.json");
const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith("--"));
const only = args.find((a) => a.startsWith("--only="))?.slice(7);
const update = args.includes("--update-baseline");
const noSim = args.includes("--no-sim");
if (!root) {
  console.error("사용법: npm run rv:suite -- <케이스 폴더> [--only=글자] [--update-baseline] [--no-sim]");
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const cases: Case[] = manifest.cases;
const cache = join(tmpdir(), "rv-suite");
mkdirSync(cache, { recursive: true });

/** 처리용 영상: 긴 변 1920 이하 + 원하는 fps */
function prepare(c: Case): string {
  const src = join(root!, c.video);
  const p = probe(src);
  if (Math.max(p.width, p.height) <= 1920 && !c.fps) return src;
  const out = join(cache, `${c.id}.mp4`);
  if (existsSync(out)) return out;
  const vf = [Math.max(p.width, p.height) > 1920 ? (p.width >= p.height ? "scale=1920:-2" : "scale=-2:1920") : null, c.fps ? `fps=${c.fps}` : null]
    .filter(Boolean)
    .join(",");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-vf", vf, "-an", "-c:v", "libx264", "-crf", "12", "-preset", "fast", out]);
  return out;
}

const pct = (a: number, b: number) => ((a - b) / b) * 100;
function truthErr(c: Case, sp: number | null): number | null {
  if (sp == null || !c.truth) return null;
  if (c.truth.speedKmh) return pct(sp, c.truth.speedKmh);
  if (c.truth.speedRange) {
    const [lo, hi] = c.truth.speedRange;
    return sp < lo ? pct(sp, lo) : sp > hi ? pct(sp, hi) : 0;
  }
  return null;
}

type Row = { id: string; tags: string[]; status: "통과" | "바뀜" | "실패" | "회귀"; text: string };
const rows: Row[] = [];
const today = new Date().toISOString().slice(0, 10);

for (const c of cases) {
  if (only && !c.id.includes(only)) continue;
  const t0 = Date.now();
  let line = "";
  let status: Row["status"] = "실패";
  try {
    const file = prepare(c);
    const src = new NodeSource(file);
    const gi = goalInput(c.goal.pts, c.goal.modes);
    const r = await analyzeRearview(src, {
      tapTime: c.tap,
      goal: gi.goal,
      goalLines: gi.lines,
      goalKind: c.goalKind ?? "adult",
      ball: { u: c.ball[0], v: c.ball[1], d: c.ball[2] },
      ballM: 0.22,
      heights: [],
    });
    const sp = r.speedKmh;
    const te = truthErr(c, sp);
    const base = c.baseline;
    if (c.wall) {
      status = r.wall && r.grade === "failed" ? "통과" : "회귀";
      line = r.wall ? r.reasons[0] : `벽에 맞은 것을 찾지 못함 (${sp?.toFixed(1) ?? r.reasons[0]})`;
    } else if (r.grade !== "failed" && sp != null) {
      const d = base?.speedKmh ? pct(sp, base.speedKmh) : 0;
      status = Math.abs(d) <= 3 ? "통과" : "바뀜";
      line =
        `${sp.toFixed(1)} km/h (${r.speedRange?.map((x) => x.toFixed(0)).join("~")}) · ${r.grade === "measured" ? "측정" : "추정"}` +
        ` · 정답 대비 ${te == null ? "-" : `${te >= 0 ? "+" : ""}${te.toFixed(1)}%${Math.abs(te) > 15 ? " ⚠" : ""}`}` +
        ` · 기준값 ${base?.speedKmh ? `${base.speedKmh.toFixed(1)} (${d >= 0 ? "+" : ""}${d.toFixed(1)}%)` : "없음"}`;
    } else {
      status = base && base.grade !== "failed" ? "회귀" : "실패";
      line = `측정 실패: ${r.reasons.join("; ")}${base ? ` · 기준값 ${base.grade === "failed" ? "실패" : base.speedKmh?.toFixed(1)}` : ""}`;
    }
    if (update && !c.wall) c.baseline = { grade: r.grade, speedKmh: sp == null ? null : +sp.toFixed(1), date: today };
  } catch (e) {
    line = `오류: ${(e as Error).message.split("\n")[0]}`;
    status = c.baseline && c.baseline.grade !== "failed" ? "회귀" : "실패";
  }
  const row = { id: c.id, tags: c.tags, status, text: `${line} · ${((Date.now() - t0) / 1000).toFixed(0)}초` };
  rows.push(row);
  console.log(`${row.status}\t${row.id}\t${row.text}`);
}

if (!noSim && !only?.length) {
  for (const sc of SIM_CASES) {
    const r = runSim(sc);
    const ok = r.points >= 20 && r.maxErr <= 4;
    const row: Row = {
      id: sc.id,
      tags: ["sim", sc.Z0 < 4 ? "near" : "normal"],
      status: ok ? "통과" : "회귀",
      text: `추적 ${r.points}점, 위치 오차 최대 ${r.maxErr.toFixed(1)}px${r.reason ? ` (${r.reason})` : ""}`,
    };
    rows.push(row);
    console.log(`${row.status}\t${row.id}\t${row.text}`);
  }
}

// 유형별 요약
const tags = [...new Set(rows.flatMap((r) => r.tags))];
console.log("\n유형별 (통과/전체)");
for (const t of tags) {
  const rs = rows.filter((r) => r.tags.includes(t));
  console.log(`  ${t.padEnd(14)} ${rs.filter((r) => r.status === "통과").length}/${rs.length}${rs.some((r) => r.status === "회귀") ? "  ← 회귀 있음" : ""}`);
}
const bad = rows.filter((r) => r.status === "회귀");
console.log(`\n전체 ${rows.length}개 · 통과 ${rows.filter((r) => r.status === "통과").length} · 바뀜 ${rows.filter((r) => r.status === "바뀜").length} · 실패 ${rows.filter((r) => r.status === "실패").length} · 회귀 ${bad.length}`);
if (update) {
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  console.log("기준값을 cases.json 에 저장했습니다.");
}
process.exit(bad.length ? 1 : 0);
