/**
 * lib/my-records 검증 — 점을 고쳐 다시 잴 때 이 폰의 최고 기록과 서버에 보내는 요청.
 *   node scripts/test-my-records.mts
 */
import assert from 'node:assert/strict';

const store = new Map<string, string>();
const calls: { url: string; method?: string }[] = [];
let status = 200;
let reply: () => unknown = () => ({});
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  document: { documentElement: { dataset: {} } },
  fetch: async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method });
    return new Response(JSON.stringify(reply()), { status });
  },
});

// node 는 확장자(.ts)가 있어야 불러오고, 앱의 tsc 설정은 .ts 확장자 import 를 막는다 → 경로를 변수로
const MOD = '../lib/my-records.ts';
const m = (await import(MOD)) as typeof import('../lib/my-records');
const kick = (clientKey: string) => ({ clientKey, measuredAt: 2, prior: null as string | null });
const best = (id: string | null) => m.readLocalBest(id)?.kmh ?? null;

for (const id of [null, 'member-a']) {
  store.clear();
  // 첫 기록이 틀려서 빠지면 최고 기록이 없어진다
  const first = kick('fk-first');
  assert.deepEqual(m.keepLocalBest(id, first, 94), { prev: null, isNew: true });
  m.dropLocalBest(id, first);
  assert.equal(best(id), null);

  // 전에 세운 최고가 있으면 그 값으로 돌아간다. 그 뒤 다시 고치면 새 값이 들어간다
  m.keepLocalBest(id, kick('fk-old00'), 80);
  const k = kick('fk-again');
  assert.deepEqual(m.keepLocalBest(id, k, 94), { prev: 80, isNew: true });
  m.dropLocalBest(id, k);
  assert.equal(best(id), 80);
  m.dropLocalBest(id, k); // 두 번 이어 실패해도 그대로
  assert.equal(best(id), 80);
  assert.deepEqual(m.keepLocalBest(id, k, 85), { prev: 80, isNew: true });
  assert.deepEqual(m.keepLocalBest(id, k, 64), { prev: 80, isNew: false });
  assert.equal(best(id), 80);

  // 이 킥이 최고가 아니었으면 건드리지 않는다
  const low = kick('fk-low000');
  m.keepLocalBest(id, low, 70);
  m.dropLocalBest(id, low);
  assert.equal(best(id), 80);
}

// 서버: 비회원은 보내지 않고, 계정이 바뀌었으면 지우지 않는다
store.clear();
assert.equal(await m.dropFreekickRecord(null, 'fk-again'), 'guest');
assert.equal(await m.dropFreekickRecord('member-a', 'fk-again'), 'login');
m.setMemberMark('member-b');
assert.equal(await m.dropFreekickRecord('member-a', 'fk-again'), 'account');
assert.equal(calls.length, 0);
m.setMemberMark('member-a');
assert.equal(await m.dropFreekickRecord('member-a', 'fk-again'), 'saved');
assert.deepEqual(calls, [{ url: '/api/me/records?key=fk-again&memberId=member-a', method: 'DELETE' }]);
status = 503;
assert.equal(await m.dropFreekickRecord('member-a', 'fk-again'), 'failed');
status = 409;
assert.equal(await m.dropFreekickRecord('member-a', 'fk-again'), 'account');

// 서버 답을 기다리는 사이 잰 기록을, 같은 값의 주인 없는 기록으로 덮지 않는다 (덮으면 뺄 수 없다)
store.clear();
status = 200;
m.setMemberMark('member-a');
const late = kick('fk-late00');
reply = () => {
  m.keepLocalBest('member-a', late, 94);
  return { memberId: 'member-a', best: { speedKmh: 94, measuredAt: '2027-01-01T00:00:00Z' } };
};
await m.syncMyRecords();
m.dropLocalBest('member-a', late);
assert.equal(best('member-a'), null);

// 그 사이 온 서버 최고가 이 킥보다 낮으면(80) 직전 최고로 기억한다: 점을 고쳐 64 가 되거나 빠지면 80 으로
for (const fix of [64, null]) {
  store.clear();
  m.setMemberMark('member-a');
  const k = kick('fk-during');
  reply = () => {
    m.keepLocalBest('member-a', k, 94);
    return { memberId: 'member-a', best: { speedKmh: 80.2, measuredAt: '2027-01-01T00:00:00Z' } };
  };
  await m.syncMyRecords(() => k);
  assert.equal(best('member-a'), 94);
  if (fix) assert.deepEqual(m.keepLocalBest('member-a', k, fix), { prev: 80, isNew: false });
  else m.dropLocalBest('member-a', k);
  assert.equal(best('member-a'), 80);
}

// 폰에 있던 직전 최고(85)가 서버(80)보다 높으면 그대로 둔다
store.clear();
m.setMemberMark('member-a');
m.keepLocalBest('member-a', kick('fk-before'), 85);
const high = kick('fk-higher');
reply = () => {
  m.keepLocalBest('member-a', high, 94);
  return { memberId: 'member-a', best: { speedKmh: 80, measuredAt: '2027-01-01T00:00:00Z' } };
};
await m.syncMyRecords(() => high);
m.dropLocalBest('member-a', high);
assert.equal(best('member-a'), 85);

console.log('내 기록 점 수정 검사 통과');
