// Neon 용량 줄이기: 화면에 꼭 필요 없는 큰 이미지·영상을 SD카드로 옮기고 DB 에서 지운다 (되살리기 가능)
//
//   node --env-file=.env.local scripts/refauto/db_archive.mjs size
//   node --env-file=.env.local scripts/refauto/db_archive.mjs export  <폴더>   # 옮길 것을 파일로 저장 (DB 그대로)
//   node --env-file=.env.local scripts/refauto/db_archive.mjs verify  <폴더>   # 파일 sha1 = id 인지, 개수 맞는지
//   node --env-file=.env.local scripts/refauto/db_archive.mjs prune   <폴더>   # verify 통과 후에만 DB 에서 지움
//   node --env-file=.env.local scripts/refauto/db_archive.mjs restore <폴더>   # 되살리기 (이미지·킥 연결 원래대로)
//
// 옮기는 것 (화면 카드에는 계속 첫 장면·궤적 그림이 보인다):
//   - 자동 제외 · 측정 불가 킥의 확인용 짧은 영상(clip)과 후보 장면들(candidateFrames)
//   - 어떤 킥도 쓰지 않는 이미지 (하루 넘은 것)
// 이런 킥은 관리자 화면에서 '되살리기'를 누르면 Mac 워커가 다시 계산하면서 영상·후보를 새로 올린다.
import pg from "pg";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const [mode, dirArg] = process.argv.slice(2);
const SLIM = ["auto_excluded", "not_measurable"];
const url = process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL || process.env.DATABASE_URL;
if (!url) throw new Error("DB 주소가 없습니다 (.env.local)");
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (s, p) => (await c.query(s, p)).rows;
const ext = (m) => (m === "video/mp4" ? "mp4" : m === "image/png" ? "png" : "jpg");

async function size() {
  const [db] = await q(`select pg_database_size(current_database())::bigint b`);
  const [img] = await q(`select count(*)::int n, coalesce(sum(length(bytes)),0)::bigint b from "RefautoImage"`);
  return { db_mb: +(Number(db.b) / 1e6).toFixed(1), images: img.n, images_mb: +(Number(img.b) / 1e6).toFixed(1) };
}

async function plan() {
  const kicks = await q(
    `select id, "videoId", kick, status, data, "candidateFrames" from "RefautoKick"
     where status = any($1) and (data->'clip'->>'imageId' is not null or jsonb_array_length(coalesce("candidateFrames",'[]'::jsonb)) > 0)`,
    [SLIM]
  );
  // 다른 킥(남길 킥)도 쓰는 이미지는 지우지 않는다
  const keepRows = await q(
    `select "overlayImageId" a, "frameImageId" b, data->'clip'->>'imageId' c, "candidateFrames" d, status from "RefautoKick"`
  );
  const keep = new Set();
  for (const r of keepRows) {
    keep.add(r.a); keep.add(r.b);
    if (!SLIM.includes(r.status)) { keep.add(r.c); for (const f of r.d ?? []) keep.add(f.imageId); }
  }
  const drop = new Set();
  for (const k of kicks) {
    const cid = k.data?.clip?.imageId;
    if (cid && !keep.has(cid)) drop.add(cid);
    for (const f of k.candidateFrames ?? []) if (!keep.has(f.imageId)) drop.add(f.imageId);
  }
  const orphans = await q(
    `select id from "RefautoImage" i where i."createdAt" < now() - interval '1 day' and not exists (
       select 1 from "RefautoKick" k where i.id in (k."overlayImageId", k."frameImageId", k.data->'clip'->>'imageId')
         or coalesce(k."candidateFrames",'[]'::jsonb) @> jsonb_build_array(jsonb_build_object('imageId', i.id)))`
  );
  for (const o of orphans) drop.add(o.id);
  return { kicks, ids: [...drop].sort() };
}

function readManifest(dir) {
  const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const kicks = fs.readFileSync(path.join(dir, "kicks.ndjson"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  return { m, kicks };
}

function verify(dir) {
  const { m, kicks } = readManifest(dir);
  let bad = 0;
  for (const im of m.images) {
    const f = path.join(dir, "images", `${im.id}.${ext(im.mime)}`);
    if (!fs.existsSync(f)) { bad++; continue; }
    const b = fs.readFileSync(f);
    if (b.length !== im.bytes || crypto.createHash("sha1").update(b).digest("hex") !== im.sha1) bad++;
  }
  const ok = bad === 0 && kicks.length === m.kicks && m.images.length === m.count;
  return { ok, images: m.images.length, kicks: kicks.length, bad };
}

if (mode === "size") {
  console.log(await size());
} else if (mode === "export") {
  const dir = dirArg;
  fs.mkdirSync(path.join(dir, "images"), { recursive: true });
  const { kicks, ids } = await plan();
  const images = [];
  for (let i = 0; i < ids.length; i += 50) {
    const rows = await q(`select id, mime, bytes, width, height, "createdAt" from "RefautoImage" where id = any($1)`, [ids.slice(i, i + 50)]);
    for (const r of rows) {
      fs.writeFileSync(path.join(dir, "images", `${r.id}.${ext(r.mime)}`), r.bytes);
      images.push({ id: r.id, mime: r.mime, width: r.width, height: r.height, createdAt: r.createdAt, bytes: r.bytes.length,
        sha1: crypto.createHash("sha1").update(r.bytes).digest("hex") });
    }
  }
  fs.writeFileSync(path.join(dir, "kicks.ndjson"), kicks.map((k) => JSON.stringify({ id: k.id, videoId: k.videoId, kick: k.kick,
    status: k.status, clip: k.data?.clip ?? null, candidateFrames: k.candidateFrames ?? null })).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ createdAt: new Date().toISOString(), statuses: SLIM,
    count: images.length, kicks: kicks.length, mb: +(images.reduce((s, x) => s + x.bytes, 0) / 1e6).toFixed(1), images }, null, 1));
  console.log({ exported: images.length, kicks: kicks.length, dir, ...verify(dir) });
} else if (mode === "verify") {
  console.log(verify(dirArg));
} else if (mode === "prune") {
  const v = verify(dirArg);
  if (!v.ok) throw new Error(`보관본 확인 실패 — 지우지 않음 ${JSON.stringify(v)}`);
  const before = await size();
  const { m, kicks } = readManifest(dirArg);
  await c.query("begin");
  for (const k of kicks) {
    await c.query(`update "RefautoKick" set data = coalesce(data,'{}'::jsonb) || '{"clip":null,"archived":true}'::jsonb, "candidateFrames" = '[]'::jsonb where id = $1`, [k.id]);
  }
  const ids = m.images.map((x) => x.id);
  let deleted = 0;
  for (let i = 0; i < ids.length; i += 200) deleted += (await c.query(`delete from "RefautoImage" where id = any($1)`, [ids.slice(i, i + 200)])).rowCount;
  await c.query("commit");
  // 지운 자리를 실제로 돌려받으려면 표를 다시 써야 한다
  await c.query(`vacuum full "RefautoImage"`);
  await c.query(`vacuum full "RefautoKick"`);
  console.log({ deleted, kicks: kicks.length, before, after: await size() });
} else if (mode === "restore") {
  const { m, kicks } = readManifest(dirArg);
  for (const im of m.images) {
    const b = fs.readFileSync(path.join(dirArg, "images", `${im.id}.${ext(im.mime)}`));
    await c.query(`insert into "RefautoImage"(id, mime, bytes, width, height, "createdAt") values ($1,$2,$3,$4,$5,$6) on conflict (id) do nothing`,
      [im.id, im.mime, b, im.width, im.height, im.createdAt]);
  }
  for (const k of kicks) {
    await c.query(`update "RefautoKick" set data = (coalesce(data,'{}'::jsonb) - 'archived') || jsonb_build_object('clip', $2::jsonb), "candidateFrames" = $3::jsonb where id = $1`,
      [k.id, JSON.stringify(k.clip), JSON.stringify(k.candidateFrames ?? [])]);
  }
  console.log({ restored: m.images.length, kicks: kicks.length, after: await size() });
} else {
  console.log("mode: size | export <폴더> | verify <폴더> | prune <폴더> | restore <폴더>");
}
await c.end();
