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
let mainKey;

test.before(async () => {
  const { getPlatformProxy } = await import('wrangler');
  worker = (await import('../worker/index.mjs')).default;
  proxy = await getPlatformProxy({ configPath: path.join(__dirname, '../wrangler.jsonc'), persist: false });
});
test.after(() => proxy.dispose());
test.beforeEach(async () => {
  blocked = false;
  mainKey = 'secret';
  const dir = path.join(__dirname, '../migrations');
  const sql = fs.readdirSync(dir).sort().map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n').replace(/--.*$/gm, '');
  for (const table of ['levels', 'daily', 'daily_rooms', 'rooms']) await proxy.env.DB.prepare(`DROP TABLE IF EXISTS ${table}`).run();
  for (const s of sql.split(';').filter((x) => x.trim())) await proxy.env.DB.prepare(s).run();
});

async function call(method, url, body, key = KEY) {
  const res = await worker.fetch(new Request(`https://x/api/levels${url}`, {
    method, headers: key ? { 'X-Author-Key': key } : {}, body: typeof body === 'object' ? JSON.stringify(body) : body,
  }), { DB: proxy.env.DB, MAIN_KEY: mainKey, WRITE_LIMIT: { limit: async () => ({ success: !blocked }) } });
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

test('作者可以只改名稱，不用重新通關', async () => {
  const { id } = await call('POST', '', walk(3));
  const before = await call('GET', `/${id}`);
  assert.equal((await call('PATCH', `/${id}`, { name: '別人改的' }, OTHER)).status, 403);
  assert.equal((await call('PATCH', `/${id}`, { name: '沒有金鑰' }, null)).status, 401);
  for (const name of ['', ' \u200b ', 5, undefined]) assert.equal((await call('PATCH', `/${id}`, { name })).status, 400);
  assert.equal((await call('PATCH', '/nope', { name: '新名字' })).status, 404);
  // 除了名稱，其他欄位送了也不會改
  const res = await call('PATCH', `/${id}`, { name: '  新\n名字 ', author: '別人', category: 'main', level: walk(4).level });
  assert.equal(res.status, 200);
  assert.equal(res.name, '新 名字');
  const after = await call('GET', `/${id}`);
  assert.deepEqual(after, { ...before, updatedAt: after.updatedAt, level: { ...before.level, name: '新 名字' } });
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
  const second = await call('GET', `?cursor=${first.next}`);
  assert.deepEqual(second.levels.map((l) => l.level.name), ['第1關', '第0關']);
  assert.equal(second.next, null);
  assert.deepEqual((await call('GET', '?mine=1', undefined, OTHER)).levels.map((l) => l.level.name), ['第5關']);
  assert.deepEqual((await call('GET', '?mine=1', undefined, null)).levels, []);
});

test('預設放進社群題庫，AI 題庫只要指定，主線要密碼', async () => {
  const ids = async (query) => (await call('GET', query)).levels.map((l) => l.id);
  const plain = await call('POST', '', walk(3));
  const ai = await call('POST', '', { ...walk(4), category: 'ai' });
  const main = { ...walk(5), category: 'main' };
  for (const key of [undefined, '', 'wrong', 5, null]) assert.equal((await call('POST', '', { ...main, mainKey: key })).status, 403);
  const first = await call('POST', '', { ...main, mainKey: 'secret' });
  const second = await call('POST', '', { ...walk(6), category: 'main', mainKey: 'secret' });
  assert.equal(second.status, 201);
  assert.deepEqual(await ids('?category=community'), [plain.id]);
  assert.deepEqual(await ids('?category=ai'), [ai.id]);
  assert.deepEqual(await ids('?category=main'), [first.id, second.id], '主線照發布順序');
  assert.equal((await ids('?mine=1')).length, 4);
  assert.equal((await call('GET', `/${ai.id}`)).category, 'ai');
  assert.equal((await call('POST', '', { ...walk(7), category: 'x' })).status, 400);
  assert.equal((await call('GET', '?category=x')).status, 400);
  mainKey = undefined;
  assert.equal((await call('POST', '', { ...walk(7), category: 'main' })).status, 403, '沒有設定密碼時不開放');
});

test('更新時沒指定題庫就留在原處，換進主線也要密碼', async () => {
  const { id } = await call('POST', '', { ...walk(3), category: 'ai' });
  await call('PUT', `/${id}`, walk(4));
  assert.equal((await call('GET', `/${id}`)).category, 'ai');
  assert.equal((await call('PUT', `/${id}`, { ...walk(4), category: 'main' })).status, 403);
  assert.equal((await call('PUT', `/${id}`, { ...walk(4), category: 'main', mainKey: 'secret' })).status, 200);
  assert.equal((await call('PUT', `/${id}`, walk(5))).status, 403, '改主線的內容也要密碼');
  assert.equal((await call('PUT', `/${id}`, { ...walk(5), category: 'community' })).status, 200);
});

test('全站每天的發布數量有上限，失敗的不算', async () => {
  const count = () => proxy.env.DB.prepare('SELECT published FROM daily').first('published');
  await call('POST', '', walk(3));
  assert.equal((await call('POST', '', walk(3))).status, 409);
  assert.equal((await call('POST', '', { ...walk(4), moves: '1r' })).status, 422);
  assert.equal(await count(), 1);
  await proxy.env.DB.prepare('UPDATE daily SET published = 499').run();
  const { id } = await call('POST', '', walk(4));
  assert.equal(await count(), 500);
  assert.equal((await call('POST', '', walk(5))).status, 429);
  assert.equal((await call('GET', '')).levels.length, 2);
  assert.equal((await call('PUT', `/${id}`, walk(6))).status, 200, '更新不受影響');
});

test('難度可以不填，填了要是 1 到 5 的整數', async () => {
  const plain = await call('POST', '', walk(3));
  assert.equal(plain.status, 201);
  assert.equal((await call('GET', `/${plain.id}`)).difficulty, null);
  for (const difficulty of [0, 6, 2.5, '3', true, [3], {}]) {
    assert.equal((await call('POST', '', { ...walk(4), difficulty })).status, 400, JSON.stringify(difficulty));
    assert.equal((await call('PATCH', `/${plain.id}`, { difficulty })).status, 400, JSON.stringify(difficulty));
  }
  const { id } = await call('POST', '', { ...walk(4), difficulty: 5 });
  assert.equal((await call('GET', '')).levels[0].difficulty, 5);
  await call('PUT', `/${id}`, walk(5));
  assert.equal((await call('GET', `/${id}`)).difficulty, 5, '更新時沒有給就維持原樣');
  await call('PUT', `/${id}`, { ...walk(5), difficulty: 1 });
  assert.equal((await call('GET', `/${id}`)).difficulty, 1);
  await call('PUT', `/${id}`, { ...walk(5), difficulty: null });
  assert.equal((await call('GET', `/${id}`)).difficulty, null);
});

test('作者可以補填難度，不用重新通關', async () => {
  const { id } = await call('POST', '', walk(3));
  assert.equal((await call('PATCH', `/${id}`, { difficulty: 3 }, OTHER)).status, 403);
  const res = await call('PATCH', `/${id}`, { difficulty: 3 });
  assert.deepEqual([res.status, res.name, res.difficulty], [200, '測試關卡', 3]);
  assert.equal((await call('PATCH', `/${id}`, { name: '只改名稱' })).difficulty, 3);
  assert.equal((await call('PATCH', `/${id}`, { name: '', difficulty: 4 })).status, 400);
  assert.equal((await call('PATCH', `/${id}`, { difficulty: null })).difficulty, null);
  assert.equal((await call('GET', `/${id}`)).level.name, '只改名稱');
});

const solutions = async (id) => (await call('GET', `/${id}/solution`, undefined, null)).solutions;
/** 作者繞了一圈才通關，最短是 n 步。 */
const detour = (n) => ({ ...walk(n), moves: `1r1l${'1r'.repeat(n)}` });
const submit = (id, moves) => call('POST', `/${id}/solution`, { moves }, null);

test('解答要另外查，列表和關卡資料都不會透露', async () => {
  const { id } = await call('POST', '', detour(3));
  await submit(id, '1r1r1r');
  assert.deepEqual(await solutions(id), [{ moves: '1r1r1r', by: 'player' }, { moves: '1r1l1r1r1r', by: 'author' }]);
  for (const url of ['', `/${id}`]) assert.equal(JSON.stringify(await call('GET', url)).includes('1r1r'), false);
  assert.equal((await call('GET', '/nope/solution')).status, 404);
  assert.equal((await call('DELETE', `/${id}/solution`)).status, 405);
  assert.equal((await call('GET', `/${id}`)).status, 200);
});

test('比較短而且真的通關的解才會留下', async () => {
  const { id } = await call('POST', '', detour(3));
  assert.equal((await call('GET', `/${id}`)).bestSteps, 5);
  for (const moves of ['1r1r', '1u1r1r', 'win', '1r1']) assert.equal((await submit(id, moves)).status, 422, moves);
  for (const moves of ['', 5, null, undefined, ['1r']]) assert.equal((await submit(id, moves)).status, 400);
  assert.deepEqual(await submit(id, '1r1l1r1r1r'), { status: 200, improved: false, bestSteps: 5 }, '一樣長不算');
  assert.equal((await solutions(id)).length, 1);
  assert.deepEqual(await submit(id, '1r1r1r'), { status: 200, improved: true, bestSteps: 3 });
  assert.deepEqual(await submit(id, '1r1r1r'), { status: 200, improved: false, bestSteps: 3 });
  const one = await call('GET', `/${id}`);
  assert.deepEqual([one.steps, one.bestSteps], [5, 3]);
  assert.equal((await submit('nope', '1r')).status, 404);
  blocked = true;
  assert.equal((await submit(id, '1r')).status, 429);
});

test('作者改了地圖，之前最短的解就作廢', async () => {
  const { id } = await call('POST', '', detour(3));
  await submit(id, '1r1r1r');
  await call('PUT', `/${id}`, { ...detour(3), author: '改名' });
  await call('PATCH', `/${id}`, { name: '只改名稱' });
  assert.equal((await call('GET', `/${id}`)).bestSteps, 3, '地圖沒變就留著');
  await call('PUT', `/${id}`, walk(3));
  assert.deepEqual(await solutions(id), [{ moves: '1r1r1r', by: 'author' }], '作者走得一樣短');
  await call('PUT', `/${id}`, detour(3));
  await submit(id, '1r1r1r');
  await call('PUT', `/${id}`, detour(4));
  assert.deepEqual(await solutions(id), [{ moves: '1r1l1r1r1r1r', by: 'author' }]);
  assert.equal((await call('GET', `/${id}`)).bestSteps, 6);
});
