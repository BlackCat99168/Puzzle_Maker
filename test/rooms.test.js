'use strict';
// 在本機模擬環境裡跑真正的 Worker、Durable Object 與 WebSocket。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../js/engine.js');

const level = (objects, floor) => ({ game: E.GAME, version: 1, name: '填水', objects, floor });
const WATER = level(['1c..'], ['..~*']);
let server;
let url;
let db;

test.before(async () => {
  const { createTestHarness } = await import('wrangler');
  server = createTestHarness({ workers: [{ configPath: path.join(__dirname, '../wrangler.jsonc') }] });
  ({ url } = await server.listen());
  db = (await server.getWorker('puzzle-maker').getEnv()).DB;
  for (const file of fs.readdirSync(path.join(__dirname, '../migrations')).sort()) {
    const sql = fs.readFileSync(path.join(__dirname, '../migrations', file), 'utf8').replace(/--.*$/gm, '');
    for (const s of sql.split(';').filter((x) => x.trim())) await db.prepare(s).run();
  }
});
test.after(() => server.close());

let visitor = 0;
async function call(method, route, body, headers = {}) {
  const res = await fetch(new URL(`/api/rooms${route}`, url), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json();
  return { code: res.status, ...data };
}
const OWNER = 'a'.repeat(36);
const as = (key) => ({ 'X-Author-Key': key, 'CF-Connecting-IP': `10.0.1.${++visitor}` });
/** 開房；model 是 null 時先不送出 ready。 */
const open = async (data = WATER, { model = 'Test-1', owner = OWNER, listed } = {}) => {
  const room = await call('POST', '', { level: data, public: listed }, as(owner));
  assert.equal(room.code, 201, room.error);
  const ready = (name) => call('POST', `/${room.id}/ready`, { model: name }, { 'X-Play-Key': room.key });
  if (model !== null) assert.equal((await ready(model)).status, 'playing');
  return { ready, ...room, play: (move, note, key = room.key) => call('POST', `/${room.id}/moves`, { move, note }, { 'X-Play-Key': key }) };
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
  const guide = fs.readFileSync(path.join(__dirname, '../play.txt'), 'utf8');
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
  assert.equal((await call('PUT', '')).code, 405);
});

test('操作太頻繁會被擋下', async () => {
  const room = await open(level(['1..'], ['..*']));
  let limited;
  for (let i = 0; i < 61 && !limited; i++) limited = (await room.play(i % 2 ? '1l' : '1r')).error;
  assert.match(limited, /每分鐘/);
});

test('全站每天的開房數量有上限', async () => {
  await db.prepare('UPDATE daily_rooms SET opened = 99').run();
  await open();
  const full = await call('POST', '', { level: WATER }, { 'CF-Connecting-IP': '10.2.0.1' });
  assert.equal(full.code, 429);
  assert.match(full.error, /名額/);
  await db.prepare('DELETE FROM daily_rooms').run();
});

test('準備好之前不洩漏地圖，準備好才開始計時', async () => {
  const room = await open(WATER, { model: null });
  const viewer = await watch(room.id);
  assert.deepEqual(JSON.parse(await viewer.next()), { waiting: true });
  const before = await call('GET', `/${room.id}`);
  assert.deepEqual(Object.keys(before).sort(), ['code', 'message', 'status']);
  assert.equal((await room.play('1r')).code, 409);
  assert.equal((await call('POST', `/${room.id}/ready`, { model: 'x' }, { 'X-Play-Key': 'wrong' })).code, 403);
  assert.equal((await room.ready('  ')).code, 400);
  assert.equal((await call('GET', '')).records.some((r) => r.id === room.id), false, '公開紀錄不能提早洩漏關卡');

  const view = await room.ready(` GPT\n5 ${'x'.repeat(60)}`);
  assert.deepEqual(view.objects, ['1c..']);
  const hello = JSON.parse(await viewer.next());
  assert.equal(hello.model.length, 40);
  assert.ok(hello.model.startsWith('GPT 5 x'));
  assert.ok(Math.abs(hello.readyAt - hello.now) < 1000);
  await room.ready('別的名字');
  const again = JSON.parse(await (await watch(room.id)).next());
  assert.equal(again.readyAt, hello.readyAt, '重送不會重新計時');
  assert.equal(again.model, hello.model);
  viewer.ws.close();
});

test('無效操作會計次，並記在下一步', async () => {
  const room = await open();
  const viewer = await watch(room.id);
  await viewer.next();
  await room.play('1u');
  await room.play('hack');
  assert.deepEqual(JSON.parse(await viewer.next()), { misses: 1, pending: 1 });
  await viewer.next();
  await room.play('1r');
  assert.equal(JSON.parse(await viewer.next()).entry.misses, 2);
  await room.play('1r');
  await room.play('1r');
  await room.play('1r'); // 通關之後的不算
  const { records } = await call('GET', '?mine=1', undefined, as(OWNER));
  const record = records.find((r) => r.id === room.id);
  assert.deepEqual([record.status, record.steps, record.actions, record.misses], ['won', 3, 3, 2]);
  viewer.ws.close();
});

test('直播紀錄：公開與否、篩選、排序和中途停止', async () => {
  await db.prepare('DELETE FROM rooms').run();
  const me = 'c'.repeat(36);
  const slow = await open(WATER, { owner: me, model: 'Slow' });
  const fast = await open(WATER, { owner: me, model: 'Fast', listed: false });
  const other = await open(level(['1..'], ['..*']), { model: 'Slow' });
  for (const room of [slow, fast]) for (let i = 0; i < 3; i++) await room.play('1r');
  await db.prepare('UPDATE rooms SET last_at = ready_at + 9000 WHERE id = ?').bind(slow.id).run();
  await db.prepare('UPDATE rooms SET last_at = ready_at + 4000 WHERE id = ?').bind(fast.id).run();
  const list = async (query, key = me) => call('GET', `?${query}`, undefined, as(key));
  const ids = async (query, key) => (await list(query, key)).records.map((r) => r.id);

  assert.deepEqual(await ids(''), [other.id, slow.id], '進行中的在最上面，不公開的不列');
  const mine = await list('mine=1&sort=time&facets=1');
  assert.deepEqual(mine.records.map((r) => [r.id, r.time, r.public]), [[fast.id, 4000, false], [slow.id, 9000, true]]);
  assert.deepEqual(mine.models, ['Fast', 'Slow']);
  assert.equal(mine.levels.length, 1);
  assert.deepEqual(await ids(`level=${mine.levels[0].hash}`), [slow.id]);
  assert.deepEqual(await ids('model=Slow&result=won'), [slow.id]);
  assert.deepEqual(await ids('result=live'), [other.id]);
  await db.prepare('UPDATE rooms SET last_at = last_at - 1900000, ready_at = ready_at - 1900000 WHERE id = ?').bind(other.id).run();
  assert.equal((await list('result=failed')).records[0].status, 'stopped');
  assert.deepEqual(await ids('result=live'), []);
  assert.equal(JSON.stringify(await list('')).includes('owner'), false);
  for (const bad of ['sort=x', 'result=constructor']) assert.equal((await list(bad)).code, 400);
  await db.prepare('UPDATE rooms SET created_at = 0 WHERE id = ?').bind(slow.id).run();
  assert.equal((await ids('')).includes(slow.id), false, '超過 30 天的不列');
});

test('只有開房的人能更正名稱、切換公開和刪除', async () => {
  const room = await open(WATER, { model: null });
  const patch = (body, key = OWNER) => call('PATCH', `/${room.id}`, body, as(key));
  assert.equal((await patch({ model: 'X' })).code, 409, '還沒開始');
  await room.ready('Claude');
  assert.equal((await patch({ model: 'X' }, 'b'.repeat(36))).code, 403);
  assert.equal((await call('PATCH', `/${room.id}`, {}, { 'CF-Connecting-IP': '10.3.0.1' })).code, 401);
  assert.equal((await patch({ model: ' ' })).code, 400);
  assert.equal((await patch({ model: 'Claude Opus', public: false })).code, 200);
  const record = (await call('GET', '?mine=1', undefined, as(OWNER))).records.find((r) => r.id === room.id);
  assert.deepEqual([record.model, record.aiModel, record.public], ['Claude Opus', 'Claude', false]);
  assert.equal((await call('DELETE', `/${room.id}`, undefined, as('b'.repeat(36)))).code, 403);
  assert.equal((await call('DELETE', `/${room.id}`, undefined, as(OWNER))).code, 200);
  assert.equal((await call('GET', `/${room.id}`)).code, 404);
  assert.equal((await room.play('1r')).code, 404);
});

test('休眠後醒來會接著玩，操作次數用完就結束，列表最多一分鐘更新一次', async () => {
  globalThis.WebSocketRequestResponsePair ??= class {};
  const { Room } = await import('../worker/rooms.mjs');
  const { sha256 } = await import('../worker/http.mjs');
  const make = async (room) => {
    const saved = new Map([['room', { level: E.parseLevel(level(['1..'], ['..*'])), keyHash: await sha256('k'), ...room }], ['log', []]]);
    const kv = { get: (k) => structuredClone(saved.get(k)), put: (k, v) => saved.set(k, structuredClone(v)) };
    const alarms = [];
    const writes = [];
    const ctx = {
      storage: { kv, setAlarm: (at) => { alarms.push(at); }, deleteAlarm() {}, deleteAll: () => saved.clear() },
      setWebSocketAutoResponse() {}, getWebSockets: () => [],
    };
    const env = { DB: { prepare: (sql) => ({ bind: (...v) => ({ run: async () => { writes.push([sql.split(' ')[0], ...v]); } }) }) } };
    const wake = () => new Room(ctx, env);
    const play = async (move) => {
      const res = await wake().fetch(new Request('https://x/moves', { method: 'POST', headers: { 'X-Play-Key': 'k' }, body: JSON.stringify({ move }) }));
      return { code: res.status, ...(await res.json()) };
    };
    return { saved, alarms, writes, wake, play };
  };
  const expires = Date.now() + 1e9;
  const { saved, alarms, writes, wake, play } = await make({ id: 'r', readyAt: 1, model: 'm', aiModel: 'm', misses: 0, pending: 0, expires });
  assert.deepEqual((await play('1r')).objects, ['.1.']);
  assert.deepEqual((await play('undo')).objects, ['1..']);
  assert.equal(alarms.length, 1);
  assert.equal(writes.length, 0);
  await wake().alarm();
  assert.equal(alarms.at(-1), expires);
  assert.deepEqual(writes.map((w) => w[0]), ['UPDATE']);
  saved.set('log', Array.from({ length: 499 }, (_, i) => ({ move: i % 2 ? '1l' : '1r', note: '', at: 0 })));
  const last = await play('1l');
  assert.equal(last.status, 'ended');
  assert.equal(last.actionsLeft, 0);
  assert.equal(writes.at(-1)[3], 'ended');
  assert.equal((await play('1r')).code, 409);
  saved.set('room', { ...saved.get('room'), expires: 1 });
  await wake().alarm();
  assert.equal(writes.at(-1)[0], 'DELETE');
  assert.equal(saved.size, 0);

  // 加入計時之前開的房間：不用 ready，也不更新列表
  const old = await make({});
  assert.deepEqual((await old.play('1r')).objects, ['.1.']);
  assert.equal((await old.play('1u')).code, 422);
  assert.deepEqual([old.alarms, old.writes], [[], []]);
  await old.wake().alarm();
  assert.equal(old.saved.size, 0);
});

test('公開的 AI 直播走出更短的解，會成為那一關的解答', async () => {
  const map = level(['1...'], ['...*']);
  const levels = async (method, route, body) => (await fetch(new URL(`/api/levels${route}`, url), { method, headers: as(OWNER), body: body && JSON.stringify(body) })).json();
  const { id } = await levels('POST', '', { level: map, author: '小明', moves: '1r1l1r1r1r' });
  const play = async (moves, options) => {
    const room = await open(map, options);
    let last;
    for (const move of moves) last = await room.play(move);
    assert.equal(last.status, 'won');
  };
  await play(['1r', '1r', '1r'], { listed: false });
  assert.equal((await levels('GET', `/${id}`)).bestSteps, 5, '沒有公開的直播不採用');
  await play(['1r', '1l', 'undo', '1r', '1r']); // 復原掉的不算
  assert.deepEqual((await levels('GET', `/${id}/solution`)).solutions[0], { moves: '1r1r1r', by: 'ai' });
});
