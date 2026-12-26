/**
 * 잘린 영상 검사 — 회귀 케이스(16:9)를 인스타처럼 잘라서, 자르지 않은 영상과 같은 속도가 나오는지 본다.
 *
 *   npx tsx scripts/rearview-app/crop-check.mts <케이스 폴더> [--only=글자] [--shape=1:1|4:5]
 *
 * 골대와 공이 다 들어가는 자리 중 가운데에 가장 가까운 곳을 자른다(다 안 들어가면 건너뜀).
 * 줄마다: 자르기 전 속도 · 자른 뒤 보통 폰 화각으로 잰 속도 · 자른 만큼 맞춘 화각(lib/lens/profile.ts cropPrior)으로 잰 속도.
 */
import { execFileSync } from "child_process";
import { readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { cropPrior, lensKey, type FocalPrior } from "../../lib/lens/profile";
import { analyzeRearview } from "../../lib/rearview/analyze";
import { goalInput, type Pt } from "../../lib/rearview/goal-taps";
import { NodeSource, probe } from "./node-source";

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith("--"));
const only = args.find((a) => a.startsWith("--only="))?.slice(7);
const [sw, sh] = (args.find((a) => a.startsWith("--shape="))?.slice(8) ?? "1:1").split(":").map(Number);
if (!root) throw new Error("사용법: npx tsx scripts/rearview-app/crop-check.mts <케이스 폴더> [--only=글자] [--shape=1:1]");
const { cases } = JSON.parse(readFileSync(new URL("./cases.json", import.meta.url), "utf8"));

for (const c of cases) {
  if (c.fps || (only && !c.id.includes(only))) continue;
  const file = join(root, c.video);
  const p = probe(file);
  const k = Math.min(1, 1920 / Math.max(p.width, p.height));
  const W = Math.round((p.width * k) / 2) * 2;
  const H = Math.round((p.height * k) / 2) * 2;
  // 짧은 변은 다 남기고 긴 변만 자른다 (4:5 는 가로 영상에선 5:4)
  const long = Math.round((Math.min(W, H) * Math.max(sw, sh)) / Math.min(sw, sh) / 2) * 2;
  const [w, h] = W >= H ? [long, H] : [W, long];
  const pts: Pt[] = [...c.goal.pts.filter(Boolean), [c.ball[0], c.ball[1]]];
  const place = (i: 0 | 1, full: number, part: number) => {
    const lo = Math.max(0, Math.max(...pts.map((q) => q[i])) + 20 - part);
    const hi = Math.min(full - part, Math.min(...pts.map((q) => q[i])) - 20);
    return part === full ? 0 : lo > hi ? null : Math.round(Math.min(hi, Math.max(lo, (full - part) / 2)) / 2) * 2;
  };
  const x = place(0, W, w);
  const y = place(1, H, h);
  if (x === null || y === null) {
    console.log(`${c.id}\t골대와 공이 ${sw}:${sh} 안에 다 안 들어감`);
    continue;
  }
  const out = join(tmpdir(), `crop-${c.id}-${sw}x${sh}.mp4`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", file, "-vf", `scale=${W}:${H},crop=${w}:${h}:${x}:${y}`, "-an", "-c:v", "libx264", "-crf", "12", "-preset", "veryfast", out]);
  const src = new NodeSource(out);
  const gi = goalInput(c.goal.pts.map((q: Pt | null) => q && [q[0] - x, q[1] - y]), c.goal.modes);
  const run = async (focalPrior?: FocalPrior) => {
    const r = await analyzeRearview(src, { tapTime: c.tap, goal: gi.goal, goalLines: gi.lines, goalKind: c.goalKind ?? "adult", ball: { u: c.ball[0] - x, v: c.ball[1] - y, d: c.ball[2] }, ballM: 0.22, heights: [], focalPrior });
    return r.speedKmh == null ? `실패(${r.reasons[0]})` : `${r.speedKmh.toFixed(1)} (${r.speedRange?.map((v) => v.toFixed(0)).join("~")}) ${r.grade}`;
  };
  const off = Math.round((100 * Math.max(Math.abs(x - (W - w) / 2) / W, Math.abs(y - (H - h) / 2) / H)) * 10) / 10;
  console.log(`${c.id}\t${W}x${H}→${w}x${h} 치우침 ${off}%\t원본 ${c.baseline?.speedKmh}\t그대로 ${await run()}\t맞춤 ${await run(cropPrior(lensKey(null, w, h)) ?? undefined)}`);
}
