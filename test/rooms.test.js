'use strict';
// 在本機模擬環境裡跑真正的 Worker、Durable Object 與 WebSocket。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const E = require('../js/engine.js');

const level = (objects, floor) => ({ game: E.GAME, version: 1, name: '填水', objects, floor });
const WATER = level(['1c..'], ['..~*']);
let server;
let url;

test.before(async () => {
  const { createTestHarness } = await import('wrangler');
  server = createTestHarness({ workers: [{ configPath: path.join(__dirname, '../wrangler.jsonc') }] });
  ({ url } = await server.listen());
  const db = (await server.getWorker('puzzle-maker').getEnv()).DB;
  await db.prepare('CREATE TABLE IF NOT EXISTS daily_rooms (day TEXT PRIMARY KEY, opened INTEGER NOT NULL)').run();
});
test.after(() => server.close());

let visitor = 0;
async function call(method, route, body, headers = {}) {
  const res = await fetch(new URL(`/api/rooms${route}`, url), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json();
  return { code: res.status, ...data };
}
const open = async (data = WATER) => {
  const room = await call('POST', '', { level: data }, { 'CF-Connecting-IP': `10.0.0.${++visitor}` });
  assert.equal(room.code, 201, room.error);
  return { ...room, play: (move, note, key = room.key) => call('POST', `/${room.id}/moves`, { move, note }, { 'X-Play-Key': key }) };
};

/** 觀戰連線；next() 依序取出收到的訊息。 */
async function watch(id) {
  const ws = new WebSocket(new URL(`/api/rooms/${id}`, url).href.replace('http', 'ws'));
  const inbox = [];
  const waiting = [];
  ws.onmessage = ({ data }) => (waiting.length ? waiting.shift()(data) : inbox.push(data));
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  return { ws, next: () => (inbox.length ? Promise.resolve(inbox.shift()) : new Promise((r) => waiting.push(r))) };
}

test('AI 逐步遊玩，觀看者即時收到，晚來的也看得到全部', async () => {
  const room = await open();
  const viewer = await watch(room.id);
  const hello = JSON.parse(await viewer.next());
  assert.deepEqual(hello.log, []);
  assert.equal(JSON.stringify(hello).includes('key'), false, '觀看者拿不到密碼');

  const first = await room.play('1r', ' 先填\n水 ');
  assert.equal(first.status, 'playing');
  assert.deepEqual(first.objects, ['.1..']);
  const push = JSON.parse(await viewer.next());
  assert.equal(push.index, 0);
  assert.equal(push.entry.move, '1r');
  assert.equal(push.entry.note, '先填 水');

  await room.play('1r');
  const last = await room.play('1r', 'x'.repeat(500));
  assert.equal(last.status, 'won');
  assert.equal(last.moves, '1r1r1r');
  const late = JSON.parse(await (await watch(room.id)).next());
  assert.deepEqual(late.log.map((l) => l.move), ['1r', '1r', '1r']);
  assert.equal(late.log[2].note.length, 200);
  viewer.ws.close();
});

test('沒有密碼不能操作，走不動不會留下紀錄', async () => {
  const room = await open();
  for (const key of ['', 'wrong']) assert.match((await room.play('1r', '', key)).error, /密碼/);
  assert.match((await room.play('1u')).error, /走不動/);
  assert.match((await room.play('hack')).error, /看不懂/);
  const view = await call('GET', `/${room.id}`);
  assert.equal(view.steps, 0);
  assert.equal(view.actionsLeft, 500);
  const guide = require('node:fs').readFileSync(path.join(__dirname, '../play.txt'), 'utf8');
  for (const field of Object.keys(view).filter((k) => k !== 'code')) assert.ok(guide.includes(`  ${field} `), `遊玩說明漏了 ${field}`);
});

test('同時送出的操作會依序處理', async () => {
  const room = await open(level(['1.......'], ['.......*']));
  await Promise.all(Array.from({ length: 5 }, () => room.play('1r')));
  assert.deepEqual((await call('GET', `/${room.id}`)).objects, ['.....1..']);
});

test('錯誤的關卡、網址和方法都會被拒絕', async () => {
  const from = (body) => call('POST', '', body, { 'CF-Connecting-IP': '10.1.0.1' });
  assert.equal((await from({})).code, 400);
  assert.equal((await from({ level: level(['..'], ['.*']) })).code, 422);
  assert.equal((await from({ level: level(['1'], ['*']) })).code, 422);
  assert.equal((await call('GET', `/${'0'.repeat(16)}`)).code, 404);
  assert.equal((await call('GET', '/nope')).code, 404);
  assert.equal((await call('PUT', `/${'0'.repeat(16)}`, {})).code, 405);
  assert.equal((await call('GET', '')).code, 405);
});

test('操作太頻繁會被擋下', async () => {
  const room = await open(level(['1..'], ['..*']));
  let limited;
  for (let i = 0; i < 61 && !limited; i++) limited = (await room.play(i % 2 ? '1l' : '1r')).error;
  assert.match(limited, /每分鐘/);
});

test('全站每天的開房數量有上限', async () => {
  const db = (await server.getWorker('puzzle-maker').getEnv()).DB;
  await db.prepare('UPDATE daily_rooms SET opened = 99').run();
  await open();
  const full = await call('POST', '', { level: WATER }, { 'CF-Connecting-IP': '10.2.0.1' });
  assert.equal(full.code, 429);
  assert.match(full.error, /名額/);
});

test('休眠後醒來會接著玩，操作次數用完就結束', async () => {
  globalThis.WebSocketRequestResponsePair ??= class {};
  const { Room } = await import('../worker/rooms.mjs');
  const saved = new Map();
  const kv = { get: (k) => structuredClone(saved.get(k)), put: (k, v) => saved.set(k, structuredClone(v)) };
  const ctx = { storage: { kv, setAlarm() {} }, setWebSocketAutoResponse() {}, getWebSockets: () => [] };
  const { sha256 } = await import('../worker/http.mjs');
  new Room(ctx).open({ level: E.parseLevel(level(['1..'], ['..*'])), keyHash: await sha256('k') });
  const play = async (move) => {
    const res = await new Room(ctx).fetch(new Request('https://x/', { method: 'POST', headers: { 'X-Play-Key': 'k' }, body: JSON.stringify({ move }) }));
    return { code: res.status, ...(await res.json()) };
  };
  assert.deepEqual((await play('1r')).objects, ['.1.']);
  assert.deepEqual((await play('undo')).objects, ['1..']);
  saved.set('log', Array.from({ length: 499 }, (_, i) => ({ move: i % 2 ? '1l' : '1r', note: '', at: 0 })));
  const last = await play('1l');
  assert.equal(last.status, 'ended');
  assert.equal(last.actionsLeft, 0);
  assert.equal((await play('1r')).code, 409);
});
