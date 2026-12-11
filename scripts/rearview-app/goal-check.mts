/**
 * 앱 골대 자동 찾기(lib/rearview/goal-detect.ts)가 refauto(scripts/refauto/detect.py)와 같은 답을 내는지 비교.
 *
 *   npx tsx scripts/rearview-app/goal-check.mts /Volumes/64B/freekick/_refauto/frames
 *
 * 폴더의 jpg 마다 파이썬 goal() → 없으면 goal_partial() 과, 앱 detectGoal() 의 '모서리' 점을 견준다 (3px 안이면 같음).
 * 필요: python3 + opencv (refauto 와 같은 환경), sharp (devDependency)
 */
import { execFileSync } from "child_process";
import { readdirSync } from "fs";
import { join } from "path";
import sharp from "sharp";
import { detectGoal } from "../../lib/rearview/goal-detect";

const folder = process.argv[2];
if (!folder) {
  console.error("사용법: npx tsx scripts/rearview-app/goal-check.mts <장면 jpg 폴더>");
  process.exit(1);
}
const py = `
import sys, json, glob, os
sys.path.insert(0, ${JSON.stringify(join(process.cwd(), "scripts/refauto"))})
import cv2, detect
out = {}
for f in sorted(glob.glob(os.path.join(sys.argv[1], '*.jpg'))):
    img = cv2.imread(f)
    g = detect.goal(img)
    if g:
        out[os.path.basename(f)] = {'corners': g['corners'], 'skip': [i for i in (0, 1) if not g['bottom_ok'][i]]}
    else:
        gp = detect.goal_partial(img)
        out[os.path.basename(f)] = {'corners': gp['corners'], 'skip': []} if gp else None
print(json.dumps(out))
`;
const ref: Record<string, { corners: ([number, number] | null)[]; skip: number[] } | null> = JSON.parse(
  execFileSync("python3", ["-c", py, folder], { maxBuffer: 64 << 20 }).toString(),
);
let same = 0;
let ms = 0;
const files = readdirSync(folder).filter((f) => f.endsWith(".jpg") && f in ref);
for (const f of files) {
  const { data, info } = await sharp(join(folder, f)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const t = performance.now();
  const g = detectGoal(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height);
  ms += performance.now() - t;
  const r = ref[f];
  let ok = !r === !g;
  if (r && g) {
    for (let i = 0; i < 4 && ok; i++) {
      if (r.skip.includes(i)) continue;
      const a = r.corners[i];
      const b = g.modes[i] === "corner" ? g.pts[i] : null;
      ok = (!a && !b) || (!!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 3);
    }
  }
  if (ok) same++;
  else console.log("다름", f, JSON.stringify(r?.corners), JSON.stringify(g?.pts));
}
console.log(`같음 ${same}/${files.length} · 장면당 평균 ${(ms / Math.max(1, files.length)).toFixed(0)} ms`);
