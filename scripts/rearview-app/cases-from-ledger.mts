/**
 * refauto 원장(_refauto/ledger.json)의 확정 킥(A·manual)을 회귀 검사 케이스(cases.json)로 넣는다.
 *
 *   npx tsx scripts/rearview-app/cases-from-ledger.mts <영상 폴더> <케이스 폴더 기준 경로>
 *   예) npx tsx scripts/rearview-app/cases-from-ledger.mts /mnt/project-files/cases/refauto cases/refauto
 *
 * <영상 폴더>: _refauto/ledger.json 이 있는 폴더 (USB 의 freekick 폴더나 그 복사본). 영상은 바로 아래나 한 단계 아래 폴더(1_확정 등)에서 찾는다.
 * <케이스 폴더 기준 경로>: rv:suite 에 넘길 케이스 폴더에서 이 영상 폴더까지의 경로 (cases.json 의 video 앞부분).
 *
 * 케이스마다
 *   - 골대: refauto 가 찾은 네 모서리 (골대 일부만 보인 킥은 모서리가 계산값이라 뺀다 — check.mts 와 같음)
 *   - 공: refauto 카메라로 멈춘 공 자리를 되짚어, 차기 1.8~0.4초 전 장면 중 원 맞춤이 가장 깨끗한 곳 (사용자가 탭하는 것을 흉내)
 *   - 정답: references.csv 의 수동 확정 속도가 있으면 그것, 없으면 refauto 자동 확정(A) 속도
 *   - 50fps 넘는 영상은 30fps 변형도 함께 넣는다
 * 이미 있는 케이스(같은 id)는 입력값만 새로 고치고 기준값(baseline)은 둔다. 새 케이스는 rv:suite --update-baseline 으로 기준값을 잡는다.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { fitRestBall, toGray } from "../../lib/rearview/track";
import { NodeSource } from "./node-source";

type Kick = {
  kick: number;
  status: string;
  goal: [number, number][];
  goal_partial?: unknown;
  /** 앱으로 잰 킥이면 app = true (appmeasure.py) */
  calib?: { app?: boolean };
  cam: { f: number; R: number[][]; t: number[]; size: [number, number] };
  fit: { speed_kmh: number; P0: number[]; t_kick: number };
};

const [folder, prefix] = process.argv.slice(2);
if (!folder || prefix === undefined) {
  console.error("사용법: npx tsx scripts/rearview-app/cases-from-ledger.mts <영상 폴더> <케이스 폴더 기준 경로>");
  process.exit(2);
}
const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(here, "cases.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const ledger = JSON.parse(readFileSync(join(folder, "_refauto", "ledger.json"), "utf8"));

// references.csv 의 수동 확정 속도
const manual = new Map<string, number>();
const csv = join(folder, "_refauto", "references.csv");
if (existsSync(csv)) {
  const lines = readFileSync(csv, "utf8").replace(/^﻿/, "").split(/\r?\n/);
  const head = lines[0].split(",");
  const iF = head.indexOf("file"), iK = head.indexOf("kick"), iS = head.indexOf("source"), iV = head.indexOf("speed_kmh"), iSt = head.indexOf("status");
  for (const l of lines.slice(1)) {
    const c = splitCsv(l);
    if (c[iS]?.trim() === "manual" && c[iSt] === "manual") manual.set(`${c[iF]}#${c[iK]}`, Number(c[iV]));
  }
}

/** 따옴표 안의 쉼표는 나누지 않는 CSV 한 줄 */
function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** 영상 찾기: 바로 아래 또는 한 단계 아래 폴더 */
function find(file: string): string | null {
  if (existsSync(join(folder, file))) return file;
  for (const d of readdirSync(folder)) {
    if (d.startsWith("_") || !statSync(join(folder, d)).isDirectory()) continue;
    if (existsSync(join(folder, d, file))) return join(d, file);
  }
  return null;
}

let added = 0, updated = 0;
for (const v of Object.values<{ file: string; info?: { fps: number }; kicks?: Kick[] }>(ledger.videos)) {
  for (const k of v.kicks ?? []) {
    if (!["A", "manual"].includes(k.status) || !k.fit || !k.cam || !k.goal || k.calib?.app) continue; // 앱으로 잰 값은 앱의 정답이 될 수 없다
    if (k.goal_partial) {
      console.log(`건너뜀 ${v.file}#${k.kick}: 골대 일부만 보임 (모서리가 계산값)`);
      continue;
    }
    const rel = find(v.file);
    if (!rel) {
      console.log(`건너뜀 ${v.file}#${k.kick}: 영상 없음`);
      continue;
    }
    const src = new NodeSource(join(folder, rel));
    if (Math.max(src.width, src.height) > 1920) {
      console.log(`건너뜀 ${v.file}#${k.kick}: 1920 넘는 해상도 (refauto 좌표와 처리 해상도가 다름)`);
      continue;
    }
    const { f, R, t, size } = k.cam;
    const P = k.fit.P0;
    const pc = [0, 1, 2].map((i) => R[i][0] * P[0] + R[i][1] * P[1] + R[i][2] * P[2] + t[i]);
    const bu = (f * pc[0]) / pc[2] + size[0] / 2;
    const bv = (f * pc[1]) / pc[2] + size[1] / 2;
    const gh = Math.abs((k.goal[0][1] + k.goal[1][1]) / 2 - (k.goal[2][1] + k.goal[3][1]) / 2);
    let ball: { u: number; v: number; d: number; resid: number } | null = null;
    let tap = 0;
    for (const back of [1.8, 1.5, 1.2, 0.9, 0.6, 0.4]) {
      const tt = k.fit.t_kick - back;
      if (tt < 0) continue;
      await src.scan(tt, tt, "full", (fa) => {
        const Rr = 80;
        const x0 = Math.round(bu) - Rr;
        const y0 = Math.round(bv) - Rr;
        const b = fitRestBall(toGray(fa.region(x0, y0, 2 * Rr, 2 * Rr), 2 * Rr, 2 * Rr), Rr, Rr, Math.max(3, 0.03 * gh), 0.3 * gh);
        if (!b || b.d < 0.1 * gh || b.d > 0.6 * gh || Math.hypot(b.u - Rr, b.v - Rr) > 25) return;
        if (!ball || b.resid < ball.resid) {
          ball = { u: b.u + x0, v: b.v + y0, d: b.d, resid: b.resid };
          tap = fa.t;
        }
      });
    }
    const b = ball as { u: number; v: number; d: number; resid: number } | null;
    if (!b) {
      console.log(`건너뜀 ${v.file}#${k.kick}: 멈춘 공 원 맞춤 실패`);
      continue;
    }
    const stem = v.file.replace(/\.[^.]+$/, "");
    const m = manual.get(`${v.file}#${k.kick}`);
    const truth = m ? { speedKmh: m, source: "수동 확정 (references.csv)" } : { speedKmh: +k.fit.speed_kmh.toFixed(1), source: k.status === "manual" ? "refauto 값을 사람이 확정" : "refauto 자동 확정(A)" };
    const fps = v.info?.fps ?? src.fps;
    const variants: (number | undefined)[] = fps > 50 ? [undefined, 30] : [undefined];
    for (const vf of variants) {
      const id = `rf-${stem}${k.kick > 1 ? `-k${k.kick}` : ""}${vf ? `-${vf}` : ""}`;
      const tags = ["refauto", fps > 50 && !vf ? "fps60" : "fps30"];
      const c = {
        id,
        video: join(prefix, rel),
        ...(vf ? { fps: vf } : {}),
        tags,
        tap: +tap.toFixed(3),
        goal: { pts: k.goal.map((p) => [+p[0].toFixed(1), +p[1].toFixed(1)]), modes: ["corner", "corner", "corner", "corner"] },
        ball: [+b.u.toFixed(1), +b.v.toFixed(1), +b.d.toFixed(1)],
        truth,
        note: `refauto ${k.status} · ${v.file}#${k.kick}`,
      };
      const i = manifest.cases.findIndex((x: { id: string }) => x.id === id);
      if (i >= 0) {
        manifest.cases[i] = { ...c, tags: [...new Set([...manifest.cases[i].tags, ...tags])], ...(manifest.cases[i].baseline ? { baseline: manifest.cases[i].baseline } : {}) };
        updated++;
      } else {
        manifest.cases.push(c);
        added++;
      }
      console.log(`${i >= 0 ? "고침" : "추가"} ${id}: 정답 ${truth.speedKmh} km/h (${truth.source}), 공 ${b.d.toFixed(0)}px, 탭 ${tap.toFixed(2)}초`);
    }
  }
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
console.log(`\n추가 ${added} · 고침 ${updated}. 새 케이스는 rv:suite --update-baseline 으로 기준값을 잡으세요.`);
