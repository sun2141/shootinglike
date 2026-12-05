/**
 * lib/capture-info 검증 — 실제 폰에서 확인한 파일 구조(2026-12-05)를 상자로 직접 만들어 같은 판단이 나오는지.
 *   node scripts/test-capture-info.mts
 */
import assert from 'node:assert/strict';
import type { BrowserDevice } from '../lib/capture-info';

// node 는 확장자(.ts)가 있어야 불러오고, 앱의 tsc 설정은 .ts 확장자 import 를 막는다 → 경로를 변수로
const MOD = '../lib/capture-info.ts';
const { readCaptureInfo, parseUserAgent, captureLabel } = (await import(MOD)) as typeof import('../lib/capture-info');

const enc = new TextEncoder();
const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
const u16 = (n: number) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n); return b; };
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const box = (t: string, ...body: Uint8Array[]) => { const b = cat(...body); return cat(u32(8 + b.length), enc.encode(t), b); };
const full = (t: string, ...body: Uint8Array[]) => box(t, new Uint8Array(4), ...body);
const zeros = (n: number) => new Uint8Array(n);

/** QuickTime mdta 메타 (FullBox 아님): keys + ilst */
function mdta(items: [string, string | number][]) {
  const keys = full('keys', u32(items.length), ...items.map(([k]) => cat(u32(8 + enc.encode(k).length), enc.encode('mdta'), enc.encode(k))));
  // ilst 항목: 상자 이름 자리에 keys 번호(1부터), 안에 data(형식 1=문자, 22=정수)
  const item = (v: string | number, i: number) => {
    const d = box('data', typeof v === 'number' ? cat(u32(22), u32(0), u16(v)) : cat(u32(1), u32(0), enc.encode(v)));
    return cat(u32(8 + d.length), u32(i + 1), d);
  };
  const ilst = box('ilst', ...items.map(([, v], i) => item(v, i)));
  return box('meta', full('hdlr', zeros(4), enc.encode('mdta'), zeros(13)), keys, ilst);
}

function tkhd(w: number, h: number, rot: number) {
  const r = (rot * Math.PI) / 180, fx = (x: number) => u32((Math.round(x * 65536) >>> 0));
  const m = cat(fx(Math.cos(r)), fx(Math.sin(r)), u32(0), fx(-Math.sin(r)), fx(Math.cos(r)), u32(0), u32(0), u32(0), u32(0x40000000));
  return full('tkhd', zeros(20), zeros(8), zeros(8), m, u32(w * 65536), u32(h * 65536));
}

function videoTrak(w: number, h: number, rot: number, fps: number, secs: number, compressor: string, trackMeta?: Uint8Array) {
  const ts = 600, frames = Math.round(fps * secs);
  const vse = box('avc1', zeros(6), u16(1), zeros(16), u16(w), u16(h), zeros(12), u16(1), new Uint8Array([compressor.length]), enc.encode(compressor.padEnd(31, '\0')), zeros(4));
  const stbl = box('stbl', full('stsd', u32(1), vse), full('stts', u32(1), u32(frames), u32(Math.round(ts / fps))));
  const mdia = box('mdia', full('mdhd', u32(0), u32(0), u32(ts), u32(Math.round(secs * ts)), zeros(4)),
    full('hdlr', zeros(4), enc.encode('vide'), zeros(13)), box('minf', full('hdlr', zeros(4), enc.encode('url '), zeros(13)), stbl));
  return box('trak', tkhd(w, h, rot), mdia, ...(trackMeta ? [trackMeta] : []));
}

const file = (brand: string, moov: Uint8Array, moovFirst = true) => {
  const ftyp = box('ftyp', enc.encode(brand), u32(0));
  const mdat = box('mdat', zeros(64));
  return new Blob([moovFirst ? cat(ftyp, moov, mdat) : cat(ftyp, mdat, moov)]);
};

const iphoneUA = parseUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1 KAKAOTALK/26.10.1 (INAPP)');
const note9UA = parseUserAgent('Mozilla/5.0 (Linux; Android 10; SM-N960N Build/QP1A.190711.020; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.8127.92 Mobile Safari/537.36 KAKAOTALK/26.10.2 (INAPP) ');
assert.deepEqual(note9UA, { model: 'SM-N960N', platform: 'android', androidVersion: '10' });
assert.deepEqual(iphoneUA, { model: null, platform: 'ios', androidVersion: null });
assert.equal(parseUserAgent('Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36').model, null); // 크롬 축약 UA

const apple = (model: string, lens?: [string, number]) => file('qt  ', box('moov',
  mdta([['com.apple.quicktime.make', 'Apple'], ['com.apple.quicktime.model', model], ['com.apple.quicktime.software', '27.2.1']]),
  videoTrak(1920, 1080, 90, 29.98, 5, 'H.264', lens ? mdta([['com.apple.quicktime.camera.lens_model', lens[0]], ['com.apple.quicktime.camera.focal_length.35mm_equivalent', String(lens[1])]]) : undefined),
));

const cases: { name: string; blob: Blob; dev: BrowserDevice; want: Partial<Record<string, unknown>> }[] = [
  { name: 'iPhone 15 Pro 1배', dev: iphoneUA, blob: apple('iPhone 15 Pro', ['iPhone 15 Pro back triple camera 6.765mm f/1.78', 24]),
    want: { model: 'iPhone 15 Pro', modelSource: 'file', focal35mm: 24, focalMm: 6.765, original: true, label: 'iPhone 15 Pro · 1배 (24mm)' } },
  { name: 'iPhone 15 Pro 0.5배', dev: iphoneUA, blob: apple('iPhone 15 Pro', ['iPhone 15 Pro back triple camera 2.22mm f/2.2', 14]),
    want: { model: 'iPhone 15 Pro', focal35mm: 14, focalMm: 2.22, label: 'iPhone 15 Pro · 0.5배 (14mm)' } },
  { name: 'iPhone 6s (렌즈 태그 없음)', dev: iphoneUA, blob: apple('iPhone 6s'),
    want: { model: 'iPhone 6s', modelSource: 'file', focal35mm: null, original: true, label: 'iPhone 6s' } },
];

const samsung = (androidVer: string, encoder?: string) => file('mp42', box('moov',
  videoTrak(1920, 1080, 90, 30, 6, encoder ?? ''),
  box('udta', box('SDLN', enc.encode('SEQ_PLAY')), box('smrd', enc.encode('TRUEBLUE')), box('smta', zeros(4), box('saut', zeros(4))),
    mdta([['com.android.version', androidVer], ['com.android.capture.fps', 30]])),
), false);
cases.push(
  { name: '노트9 원본 (이 폰)', dev: note9UA, blob: samsung('10'),
    want: { model: 'SM-N960N', modelSource: 'browser', original: true, focal35mm: null, label: 'SM-N960N · 이 폰으로 찍은 영상으로 보고 판단' } },
  { name: '다른 안드로이드 버전 영상 (받은 영상)', dev: note9UA, blob: samsung('13'), want: { model: null, modelSource: null, original: false, label: null } },
  { name: '다시 인코딩된 영상', dev: note9UA, blob: samsung('10', 'Lavf58.12.100'), want: { model: null, reencoded: true, original: false } },
  { name: '아이폰에서 받은 삼성 영상', dev: iphoneUA, blob: samsung('10'), want: { model: null, original: false } },
);

let fail = 0;
for (const c of cases) {
  const r = await readCaptureInfo(c.blob, c.dev);
  const got: Record<string, unknown> = { ...r, label: captureLabel(r) };
  try {
    for (const [k, v] of Object.entries(c.want)) assert.deepEqual(got[k], v, `${k}`);
    assert.equal(r.container.width, 1920);
    assert.equal(r.container.rotation, 90);
    assert.ok(r.container.fps && Math.abs(r.container.fps - (c.name.startsWith('iPhone') ? 29.98 : 30)) < 0.1, `fps ${r.container.fps}`);
    console.log(`ok   ${c.name}: ${captureLabel(r) ?? '(기종 모름)'}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${c.name}: ${(e as Error).message}\n     ${JSON.stringify({ ...got, tags: undefined })}`);
  }
}
if (fail) process.exit(1);
console.log(`\n${cases.length}개 모두 통과`);
