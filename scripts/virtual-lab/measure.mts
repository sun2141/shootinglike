/**
 * 실험 영상 하나를 앱과 같은 코드·같은 순서(lib/virtual-lab/measure-clip.ts)로 측정해 json 으로 낸다.
 *
 *   npx tsx scripts/virtual-lab/measure.mts [--lens-known] [--no-goal] a.mp4 [b.mp4 …]     (a.mp4.json 정답이 옆에 있어야 함 → a.mp4.result.json)
 *
 * --lens-known: '내 폰 확인' 으로 화각을 재 둔 폰처럼, 장면의 진짜 화각을 1% 오차로 알려 주고 잰다.
 * --no-goal: 골대가 안 보인다고 치고 '공이 날아간 쪽'만 눌러 잰다 (lib/rearview/no-goal.ts).
 */
import { readFileSync, writeFileSync } from "fs";
import { measureClip, type Truth } from "../../lib/virtual-lab/measure-clip";
import { cropPrior, lensKey } from "../../lib/lens/profile";
import { NodeSource } from "../rearview-app/node-source";

const known = process.argv.includes("--lens-known");
const noGoal = process.argv.includes("--no-goal");

async function one(file: string) {
  const tr = JSON.parse(readFileSync(`${file}.json`, "utf8")) as Truth;
  const lens = tr.spec?.lens;
  const src = new NodeSource(file);
  const focalPrior = known && lens ? { ratio: lens, sigma: 0.01 * lens } : cropPrior(lensKey(null, src.width, src.height));
  return measureClip(src, tr, { noGoal, ...(focalPrior ? { focalPrior } : {}) });
}

for (const f of process.argv.slice(2)) {
  if (f.startsWith("--")) continue;
  let out: unknown;
  try {
    out = await one(f);
  } catch (e) {
    out = { error: (e as Error).message.split("\n")[0] };
  }
  writeFileSync(`${f}.result.json`, JSON.stringify(out));
}
