'use strict';
// 用 wrangler 的本機模擬環境跑真正的 D1，需要先 npm install。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../js/engine.js');

const KEY = 'a'.repeat(36);
const OTHER = 'b'.repeat(36);
const level = (row, floor, name = '測試關卡') => ({ game: E.GAME, version: 1, name, objects: [row], floor: [floor] });
/** 一條走廊，戰士往右走 n 步就通關。 */
const walk = (n, name) => ({ level: level(`1${'.'.repeat(n)}`, `${'.'.repeat(n)}*`, name), author: '小明', moves: '1r'.repeat(n) });

let proxy;
let worker;
let blocked = false;

test.before(async () => {
  const { getPlatformProxy } = await import('wrangler');
  worker = (await import('../worker/index.mjs')).default;
  proxy = await getPlatformProxy({ configPath: path.join(__dirname, '../wrangler.jsonc'), persist: false });
});
test.after(() => proxy.dispose());
test.beforeEach(async () => {
  blocked = false;
  const sql = fs.readFileSync(path.join(__dirname, '../migrations/0001_levels.sql'), 'utf8').replace(/--.*$/gm, '');
  await proxy.env.DB.prepare('DROP TABLE IF EXISTS levels').run();
  for (const s of sql.split(';').filter((x) => x.trim())) await proxy.env.DB.prepare(s).run();
});

async function call(method, url, body, key = KEY) {
  const res = await worker.fetch(new Request(`https://x/api/levels${url}`, {
    method, headers: key ? { 'X-Author-Key': key } : {}, body: typeof body === 'object' ? JSON.stringify(body) : body,
  }), { DB: proxy.env.DB, WRITE_LIMIT: { limit: async () => ({ success: !blocked }) } });
  return { status: res.status, ...(await res.json()) };
}

test('真的通關才能發布，發布後別人看得到', async () => {
  const { status, id } = await call('POST', '', walk(3));
  assert.equal(status, 201);
  const one = await call('GET', `/${id}`, undefined, null);
  assert.equal(one.level.name, '測試關卡');
  assert.equal(one.author, '小明');
  assert.equal(one.steps, 3);
  assert.equal(one.mine, false);
  assert.deepEqual(E.parseLevel(one.level), one.level);
  const all = await call('GET', '', undefined, OTHER);
  assert.deepEqual(all.levels.map((l) => l.id), [id]);
  assert.equal(JSON.stringify(all).includes('1r1r'), false, '不能洩漏解法');
  assert.equal(JSON.stringify(all).includes('key'), false);
});

test('用祭司、詩人、德魯伊通關的關卡也能發布', async () => {
  // 德魯伊把樹叢變成水晶，詩人帶著大家往右走四格
  const body = { level: level('456T....', '....***.'), author: '小明', moves: '6r5r5r5r5r' };
  const { status, id } = await call('POST', '', body);
  assert.equal(status, 201);
  assert.equal((await call('GET', `/${id}`)).level.objects[0], '456T....');
  assert.equal((await call('POST', '', { ...body, moves: '5r5r5r5r' })).status, 422, '樹叢沒變成水晶就走不動');
});

test('用水晶填水過關的關卡也能發布', async () => {
  const body = { level: level('1c..', '..~*'), author: '小明', moves: '1r1r1r' };
  assert.equal((await call('POST', '', { ...body, level: level('1.c.', '.~.*') })).status, 422, '英雄不能走進水裡');
  assert.equal((await call('POST', '', body)).status, 201);
});

test('假的通關紀錄都會被拒絕', async () => {
  const ok = walk(3);
  for (const moves of ['', '1r1r', '1r1r1r1r', '1u1r1r1r', '2r1r1r', '1r1r1', 'win', undefined, null, 5, ['1r'], '1r'.repeat(2001)]) {
    assert.equal((await call('POST', '', { ...ok, moves })).status, 422, String(moves).slice(0, 20));
  }
  assert.equal((await call('POST', '', { ...ok, level: level('1c..', '...*') })).status, 422, '水晶擋住終點');
  assert.equal((await call('POST', '', { ...ok, level: level('1', '*'), moves: '' })).status, 422);
  assert.equal((await call('GET', '')).levels.length, 0);
});

test('壞掉的資料會被拒絕，不會變成伺服器錯誤', async () => {
  const ok = walk(3);
  for (const body of ['', 'x', 'null', '5', '[]', {}, { ...ok, level: null }, { ...ok, level: { ...ok.level, objects: ['1?..'] } },
    { ...ok, level: { ...ok.level, name: ' \u200b ' } }, { ...ok, author: '' }, { ...ok, author: 5 }]) {
    assert.equal((await call('POST', '', body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await call('POST', '', 'x'.repeat(40000))).status, 413);
  assert.equal((await call('POST', '', ok, null)).status, 401);
  assert.equal((await call('PATCH', '', ok)).status, 405);
  assert.equal((await call('GET', '/nope')).status, 404);
});

test('只有作者能更新和刪除，更新也要重新驗證', async () => {
  const { id } = await call('POST', '', walk(3));
  assert.equal((await call('PUT', `/${id}`, walk(4), OTHER)).status, 403);
  assert.equal((await call('DELETE', `/${id}`, undefined, OTHER)).status, 403);
  assert.equal((await call('PUT', `/${id}`, { ...walk(4), moves: '1r' })).status, 422);
  assert.equal((await call('GET', `/${id}`)).steps, 3);
  assert.equal((await call('PUT', `/${id}`, walk(4, '新版'))).status, 200);
  const one = await call('GET', `/${id}`);
  assert.equal(one.steps, 4);
  assert.equal(one.level.name, '新版');
  assert.equal(one.mine, true);
  assert.equal((await call('PUT', `/${id}`, walk(4, '只改名字'))).status, 200);
  assert.equal((await call('DELETE', `/${id}`)).status, 200);
  assert.equal((await call('GET', `/${id}`)).status, 404);
  assert.equal((await call('PUT', `/${id}`, walk(4))).status, 404);
});

test('擋掉一模一樣的關卡和太頻繁的寫入', async () => {
  await call('POST', '', walk(3));
  assert.equal((await call('POST', '', walk(3, '換個名字'), OTHER)).status, 409);
  const { id } = await call('POST', '', walk(4));
  assert.equal((await call('PUT', `/${id}`, walk(3))).status, 409);
  blocked = true;
  assert.equal((await call('POST', '', walk(5))).status, 429);
  assert.equal((await call('GET', '')).status, 200);
});

test('分頁與「我發布的」', async () => {
  for (let i = 0; i < 26; i++) {
    const rows = Array.from({ length: 2 }, (_, y) => (y ? i.toString(2).padStart(6, '0').replace(/[01]/g, (b) => (b === '1' ? 'c' : '.')) : '1.....'));
    const body = { level: { ...level('', ''), name: `第${i}關`, objects: rows, floor: ['.*....', '......'] }, author: '小明', moves: '1r' };
    assert.equal((await call('POST', '', body, i === 5 ? OTHER : KEY)).status, 201);
  }
  const first = await call('GET', '');
  assert.equal(first.levels.length, 24);
  assert.equal(first.levels[0].level.name, '第25關');
  const second = await call('GET', `?before=${first.next}`);
  assert.deepEqual(second.levels.map((l) => l.level.name), ['第1關', '第0關']);
  assert.equal(second.next, null);
  assert.deepEqual((await call('GET', '?mine=1', undefined, OTHER)).levels.map((l) => l.level.name), ['第5關']);
  assert.deepEqual((await call('GET', '?mine=1', undefined, null)).levels, []);
});
