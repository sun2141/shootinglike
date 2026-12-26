/**
 * 촬영 정보 — 영상 파일 머리(MP4/MOV 상자)만 읽어 어떤 폰·렌즈로 찍었는지 알아낸다. 영상은 어디에도 보내지 않는다.
 *
 * 왜: 공 뒤 대각선 구도에서는 골대·공만으로 초점거리가 정해지지 않아 속도가 초점거리에 거의 비례한다
 * (refauto 시험: 초점거리 ±15% → 속도 ±20%). 폰·렌즈를 알면 초점거리 사전값을 좁힐 수 있다.
 *
 * 실제 폰에서 사진 보관함으로 고른 파일로 확인한 것 (2026-12-05, claude/goalless-measure.md):
 *  - iPhone: moov 메타에 기종(com.apple.quicktime.model). 최근 iOS 는 영상 트랙 안 메타에
 *    렌즈(camera.lens_model)·35mm 환산 초점거리(camera.focal_length.35mm_equivalent)까지 — 0.5배 14 / 1배 24 (15 Pro)
 *  - 안드로이드(삼성 노트9): 파일엔 기종이 없다 (com.android.version·capture.fps, 삼성 udta 상자 SDLN·smrd·smta 뿐).
 *    브라우저는 이 폰 기종을 알려주므로, 이 폰에서 찍은 원본으로 보일 때만 그것을 쓴다
 *  - 고를 때 다시 인코딩되지 않았다 (카카오톡 인앱 브라우저, iOS·안드로이드 모두)
 */

export interface CaptureInfo {
  /** 최종 판단한 촬영 기종 (없으면 null) */
  model: string | null;
  make: string | null;
  /** model 을 어디서 알았나: 파일 태그 / 이 폰 브라우저(원본으로 보일 때만) */
  modelSource: 'file' | 'browser' | null;
  /** 렌즈 설명 (iPhone: "iPhone 15 Pro back triple camera 6.765mm f/1.78") */
  lensModel: string | null;
  /** 35mm 환산 초점거리 (mm) — 사진 기준. 영상은 크롭·손떨림 보정으로 화각이 조금 더 좁다 */
  focal35mm: number | null;
  /** 실제 렌즈 초점거리 (mm), lensModel 에서 */
  focalMm: number | null;
  software: string | null;
  /** 이 폰 브라우저가 알려준 기종 (영상을 찍은 폰과 다를 수 있음) */
  browserDevice: string | null;
  /** 폰 카메라 원본으로 보이나 (다시 인코딩·편집되지 않음) */
  original: boolean;
  reencoded: boolean;
  /** 찍은 시각 (ms). 아이폰은 시작, 삼성은 끝날 때 적기도 한다. 메신저로 받은 영상에는 대개 없다 */
  shotAt: number | null;
  container: { brand: string | null; codec: string | null; width: number | null; height: number | null; rotation: number; fps: number | null };
  /** 진단용: 읽은 태그 전부 (트랙 안 것은 '트랙:' 접두) */
  tags: Record<string, string | number>;
}

// ------------------------------------------------------------ 상자 읽기
type Box = { type: string; o: number; end: number; body: number };

const fourcc = (dv: DataView, o: number) =>
  String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));

function text(dv: DataView, o: number, n: number): string {
  const len = Math.max(0, Math.min(n, dv.byteLength - o));
  return new TextDecoder('utf-8').decode(new Uint8Array(dv.buffer, dv.byteOffset + o, len)).replace(/\0+$/, '');
}

function children(dv: DataView, start: number, end: number): Box[] {
  const out: Box[] = [];
  let o = start;
  while (o + 8 <= end) {
    let size = dv.getUint32(o);
    let hdr = 8;
    const type = fourcc(dv, o + 4);
    if (size === 1) {
      if (o + 16 > end) break;
      size = dv.getUint32(o + 8) * 2 ** 32 + dv.getUint32(o + 12);
      hdr = 16;
    } else if (size === 0) size = end - o;
    if (size < hdr || o + size > end) break;
    out.push({ type, o, end: o + size, body: o + hdr });
    o += size;
  }
  return out;
}

async function bytes(file: Blob, start: number, len: number): Promise<DataView> {
  const end = Math.min(file.size, start + len);
  return new DataView(await file.slice(start, end).arrayBuffer());
}

/** 'meta' 상자: QuickTime(mdta) 은 FullBox 가 아니고 ISO 는 버전·플래그 4바이트가 붙는다. keys + ilst → 이름: 값 */
function parseMeta(dv: DataView, b: Box, out: Record<string, string | number>, prefix = ''): void {
  let s = b.body;
  if (!(b.body + 8 <= b.end && fourcc(dv, b.body + 4) === 'hdlr')) s += 4;
  const kids = children(dv, s, b.end);
  const keys: string[] = [];
  for (const k of kids) {
    if (k.type !== 'keys' || k.body + 8 > k.end) continue;
    const n = dv.getUint32(k.body + 4);
    let o = k.body + 8;
    for (let i = 0; i < n && o + 8 <= k.end; i++) {
      const ks = dv.getUint32(o);
      if (ks < 8) break;
      keys.push(text(dv, o + 8, ks - 8));
      o += ks;
    }
  }
  for (const k of kids) {
    if (k.type !== 'ilst') continue;
    for (const it of children(dv, k.body, k.end)) {
      const idx = dv.getUint32(it.o + 4);
      const name = keys.length && idx >= 1 && idx <= keys.length ? keys[idx - 1] : it.type;
      for (const d of children(dv, it.body, it.end)) {
        if (d.type !== 'data' || d.body + 8 > d.end) continue;
        const kind = dv.getUint32(d.body) & 0xffffff;
        const vo = d.body + 8;
        const vn = d.end - vo;
        let val: string | number;
        if (kind === 23 && vn === 4) val = dv.getFloat32(vo);
        else if (kind === 24 && vn === 8) val = dv.getFloat64(vo);
        else if ((kind === 21 || kind === 22) && vn >= 1 && vn <= 4) val = vn === 1 ? dv.getUint8(vo) : vn === 2 ? dv.getUint16(vo) : dv.getUint32(vo);
        else if (kind === 1 || kind === 0) val = text(dv, vo, vn);
        else continue;
        out[prefix + name] = val;
      }
    }
  }
}

interface Track { kind?: string; codec?: string; w?: number; h?: number; rot?: number; ts?: number; dur?: number; frames?: number; compressor?: string }

function parseTrak(dv: DataView, t: Box, tags: Record<string, string | number>): Track {
  const tr: Track = {};
  const walk = (s: number, e: number) => {
    for (const b of children(dv, s, e)) {
      if (b.type === 'mdia' || b.type === 'minf' || b.type === 'stbl') walk(b.body, b.end);
      else if (b.type === 'meta') parseMeta(dv, b, tags, '트랙:');
      else if (b.type === 'udta') {
        for (const u of children(dv, b.body, b.end)) if (u.type === 'meta') parseMeta(dv, u, tags, '트랙:');
      } else if (b.type === 'tkhd') {
        const base = b.body + (dv.getUint8(b.body) === 1 ? 88 : 76);
        if (base + 8 > b.end) continue;
        tr.w = dv.getUint32(base) / 65536;
        tr.h = dv.getUint32(base + 4) / 65536;
        tr.rot = ((Math.round((Math.atan2(dv.getInt32(base - 32), dv.getInt32(base - 36)) * 180) / Math.PI) % 360) + 360) % 360;
      } else if (b.type === 'hdlr') {
        if (!tr.kind) tr.kind = fourcc(dv, b.body + 8); // QuickTime 은 minf 안에도 데이터 hdlr 가 있다 — mdia 의 것(먼저)만
      } else if (b.type === 'mdhd') {
        const v1 = dv.getUint8(b.body) === 1;
        tr.ts = dv.getUint32(b.body + (v1 ? 20 : 12));
        tr.dur = v1 ? dv.getUint32(b.body + 24) * 2 ** 32 + dv.getUint32(b.body + 28) : dv.getUint32(b.body + 16);
      } else if (b.type === 'stsd' && b.body + 16 <= b.end) {
        const e0 = b.body + 8;
        tr.codec = fourcc(dv, e0 + 4);
        if (e0 + 8 + 74 <= b.end && tr.kind === 'vide') {
          const n = dv.getUint8(e0 + 8 + 42);
          tr.compressor = text(dv, e0 + 8 + 43, Math.min(n, 31));
        }
      } else if (b.type === 'stts' && b.body + 8 <= b.end) {
        const n = dv.getUint32(b.body + 4);
        let c = 0;
        for (let i = 0; i < n && b.body + 16 + i * 8 <= b.end; i++) c += dv.getUint32(b.body + 8 + i * 8);
        tr.frames = c;
      }
    }
  };
  walk(t.body, t.end);
  return tr;
}

function printable(dv: DataView, s: number, e: number): string {
  const raw = new Uint8Array(dv.buffer, dv.byteOffset + s, Math.max(0, Math.min(e - s, 4096)));
  const words: string[] = [];
  let cur = '';
  for (const c of raw) {
    if (c >= 32 && c < 127) cur += String.fromCharCode(c);
    else {
      if (cur.length >= 3) words.push(cur);
      cur = '';
    }
  }
  if (cur.length >= 3) words.push(cur);
  return words.join(' | ');
}

// ------------------------------------------------------------ 이 폰 브라우저
export interface BrowserDevice {
  model: string | null;
  platform: 'android' | 'ios' | 'other';
  androidVersion: string | null;
}

/** 이 폰의 기종. 안드로이드 크롬은 UA 에서 기종을 지우므로(K) userAgentData 로 묻는다. iPhone 은 세부 모델을 안 알려준다 */
export async function browserDevice(): Promise<BrowserDevice> {
  if (typeof navigator === 'undefined') return { model: null, platform: 'other', androidVersion: null };
  const ua = navigator.userAgent || '';
  const base = parseUserAgent(ua);
  const uad = (navigator as Navigator & {
    userAgentData?: { getHighEntropyValues?: (h: string[]) => Promise<{ model?: string; platformVersion?: string }> };
  }).userAgentData;
  if (!base.model && uad?.getHighEntropyValues) {
    try {
      const h = await uad.getHighEntropyValues(['model', 'platformVersion']);
      if (h.model) base.model = h.model;
      if (h.platformVersion && base.platform === 'android' && !base.androidVersion) base.androidVersion = h.platformVersion.split('.')[0];
    } catch {
      // 거절되면 UA 만으로
    }
  }
  return base;
}

export function parseUserAgent(ua: string): BrowserDevice {
  const a = ua.match(/Android ([\d.]+);\s*([^;)]+?)(?:\s+Build\/[^;)]*)?[;)]/);
  if (a) {
    const model = a[2].trim();
    return { model: model && model !== 'K' ? model : null, platform: 'android', androidVersion: a[1].split('.')[0] };
  }
  if (/iPhone|iPad|iPod/.test(ua)) return { model: null, platform: 'ios', androidVersion: null };
  return { model: null, platform: 'other', androidVersion: null };
}

// ------------------------------------------------------------ 본체
export async function readCaptureInfo(file: Blob, device?: BrowserDevice): Promise<CaptureInfo> {
  const tags: Record<string, string | number> = {};
  const tracks: Track[] = [];
  let brand: string | null = null;
  const udta: string[] = [];
  let created: number | null = null;

  // 맨 위 상자들: moov 는 앞(iPhone·보정된 mp4)이나 뒤(삼성·mdat 먼저)에 있다
  let off = 0;
  let moov: { off: number; size: number; hdr: number } | null = null;
  for (let i = 0; i < 64 && off + 8 <= file.size; i++) {
    const h = await bytes(file, off, 16);
    let size = h.getUint32(0);
    let hdr = 8;
    const type = fourcc(h, 4);
    if (size === 1 && h.byteLength >= 16) {
      size = h.getUint32(8) * 2 ** 32 + h.getUint32(12);
      hdr = 16;
    } else if (size === 0) size = file.size - off;
    if (size < hdr) break;
    if (type === 'ftyp') brand = fourcc(await bytes(file, off + hdr, 4), 0);
    if (type === 'moov') moov = { off, size, hdr };
    off += size;
  }
  if (moov && moov.size <= 64 * 1024 * 1024) {
    const dv = await bytes(file, moov.off, moov.size);
    for (const b of children(dv, moov.hdr, dv.byteLength)) {
      if (b.type === 'trak') tracks.push(parseTrak(dv, b, tags));
      else if (b.type === 'meta') parseMeta(dv, b, tags);
      else if (b.type === 'mvhd') {
        // 1904년부터 센 초 (UTC)
        const s = dv.getUint8(b.body) === 1 ? dv.getUint32(b.body + 4) * 2 ** 32 + dv.getUint32(b.body + 8) : dv.getUint32(b.body + 4);
        created = (s - 2082844800) * 1000;
      } else if (b.type === 'udta') {
        for (const u of children(dv, b.body, b.end)) {
          udta.push(u.type);
          if (u.type === 'meta') parseMeta(dv, u, tags);
          else if (u.type.charCodeAt(0) === 0xa9 && u.end - u.body > 4) {
            tags[u.type] = text(dv, u.body + 4, Math.min(dv.getUint16(u.body), u.end - u.body - 4));
          } else if (u.end > u.body) tags['udta:' + u.type] = printable(dv, u.body, u.end);
        }
      }
    }
  }

  const get = (...names: string[]): string | number | null => {
    for (const n of names) for (const p of ['', '트랙:']) if (tags[p + n] !== undefined && tags[p + n] !== '') return tags[p + n];
    return null;
  };
  const str = (v: string | number | null) => (v === null ? null : String(v).trim() || null);

  const v = tracks.find((t) => t.kind === 'vide') ?? {};
  const fps = v.frames && v.dur && v.ts ? v.frames / (v.dur / v.ts) : null;
  const encoder = str(get('encoder', '©too'));
  const reencoded = /lavf|ffmpeg|handbrake|capcut|inshot|vllo/i.test(`${encoder ?? ''} ${v.compressor ?? ''}`);

  const fileModel = str(get('com.apple.quicktime.model', 'com.android.model', '©mod'));
  const make = str(get('com.apple.quicktime.make', 'com.android.manufacturer', '©mak'));
  const lensModel = str(get('com.apple.quicktime.camera.lens_model'));
  const f35raw = get('com.apple.quicktime.camera.focal_length.35mm_equivalent');
  const f35 = f35raw === null ? null : Number(f35raw);
  const mm = lensModel?.match(/([\d.]+)\s*mm/);
  const androidVer = str(get('com.android.version'));
  const samsungBox = udta.some((t) => t === 'smta' || t === 'SDLN' || t === 'smrd');

  const dev = device ?? (await browserDevice());
  // 안드로이드: 파일엔 기종이 없으니, 이 폰에서 찍은 원본으로 보일 때만 이 폰 기종을 쓴다
  //  - 다시 인코딩되지 않음, 안드로이드 카메라 표시(com.android.version) 가 있고 이 폰의 안드로이드 버전과 같음
  //  - 삼성 기종이면 삼성 카메라 상자도 있어야 함
  const androidOriginalHere =
    !reencoded &&
    dev.platform === 'android' &&
    !!dev.model &&
    androidVer !== null &&
    dev.androidVersion !== null &&
    androidVer.split('.')[0] === dev.androidVersion &&
    (!/^SM-/.test(dev.model) || samsungBox);

  // 아이폰: '2026-12-27T10:11:12+0900' (사파리는 콜론 없는 시간대를 못 읽는다)
  const appleAt = Date.parse(String(get('com.apple.quicktime.creationdate') ?? '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
  const shotAt = Number.isFinite(appleAt) ? appleAt : created !== null && created > Date.UTC(2015, 0) ? created : null;

  const appleOriginal = !reencoded && !!fileModel && /^iPhone|^iPad/.test(fileModel);
  let model: string | null = fileModel;
  let modelSource: CaptureInfo['modelSource'] = fileModel ? 'file' : null;
  if (!model && androidOriginalHere) {
    model = dev.model;
    modelSource = 'browser';
  }

  return {
    model,
    make: make ?? (modelSource === 'browser' && /^SM-/.test(model ?? '') ? 'samsung' : null),
    modelSource,
    lensModel,
    focal35mm: f35 !== null && Number.isFinite(f35) && f35 > 0 ? f35 : null,
    focalMm: mm ? Number(mm[1]) : null,
    software: str(get('com.apple.quicktime.software', 'com.android.version', '©swr')),
    browserDevice: dev.model,
    original: appleOriginal || androidOriginalHere,
    reencoded,
    shotAt,
    container: { brand, codec: v.codec ?? null, width: v.w ?? null, height: v.h ?? null, rotation: v.rot ?? 0, fps },
    tags,
  };
}

/** 결과 화면 한 줄: "iPhone 15 Pro · 0.5배 (14mm)" */
export function captureLabel(c: CaptureInfo | null): string | null {
  if (!c || !c.model) return null;
  const parts = [c.model];
  if (c.focal35mm) {
    const zoom = c.focal35mm < 20 ? '0.5배' : c.focal35mm > 40 ? '망원' : '1배';
    parts.push(`${zoom} (${Math.round(c.focal35mm)}mm)`);
  }
  if (c.modelSource === 'browser') parts.push('이 폰으로 찍은 영상으로 보고 판단');
  return parts.join(' · ');
}
