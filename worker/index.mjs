/*
 * 線上關卡的後端（Cloudflare Workers + D1）。AI 遊玩的房間在 rooms.mjs。
 *
 *   GET    /api/levels?category=&mine=1&cursor=  已驗證的關卡；主線照發布順序，其他新的在前
 *   GET    /api/levels/:id
 *   GET    /api/levels/:id/solution    知道的解，最短的在前；其他 API 都不會透露解法
 *   POST   /api/levels/:id/solution    玩家通關的步驟 { moves }，驗證後比較短才會留下；不用金鑰
 *   POST   /api/levels                 發布 { level, author, moves, category, mainKey, difficulty }
 *   PUT    /api/levels/:id             更新自己的關卡，一樣要附通關紀錄
 *   PATCH  /api/levels/:id             只改自己關卡的名稱或難度 { name, difficulty }，地圖沒變，不用再附通關紀錄
 *   DELETE /api/levels/:id
 *
 * 沒有帳號：瀏覽器自己產生一把金鑰放在 X-Author-Key，資料庫只存它的雜湊。
 * 前端回報的「通關」一律不信，這裡會用同一套規則從頭重播。
 * category 是 community（預設）、ai 或 main；放進主線要附上和 MAIN_KEY 相同的 mainKey。
 * difficulty 是作者填的難度，1 到 5 的整數；可以不填，null 代表清除。更新時沒有這個欄位就維持原樣。
 */
import E from '../js/engine.js';
import { Refusal, answer, authorKey, cleanText, json, readBody, sha256 } from './http.mjs';
import { Room, routeRooms } from './rooms.mjs';
import { listSolutions, submitSolution } from './solutions.mjs';

export { Room };

const PAGE = 24;
const MAX_AUTHOR = 20;
const MAX_NAME = 60;
const DAILY_LIMIT = 500; // 全站每天最多發布幾關，避免有人用程式灌滿資料庫
const CATEGORIES = ['main', 'community', 'ai'];

function levelName(value) {
  const name = cleanText(value, MAX_NAME);
  if (!name) throw new Refusal(400, '請填寫關卡名稱。');
  return name;
}

/** 作者填的難度；沒有這個欄位就用 fallback。 */
function levelDifficulty(value, fallback) {
  if (value === undefined) return fallback;
  if (value !== null && !(Number.isInteger(value) && value >= 1 && value <= 5)) throw new Refusal(400, '難度要填 1 到 5 的整數。');
  return value;
}

/** 檢查投稿並重播通關紀錄，回傳可以存進資料庫的欄位。 */
async function verify({ level: data, author: rawAuthor, moves }) {
  let level;
  try {
    level = E.parseLevel(data);
  } catch (err) {
    throw new Refusal(400, err.message);
  }
  const name = levelName(data.name);
  const author = cleanText(rawAuthor, MAX_AUTHOR);
  if (!author) throw new Refusal(400, '請填寫暱稱。');
  const error = E.check(level).find((i) => i.level === 'error');
  if (error) throw new Refusal(422, error.text);
  const problem = E.checkProof(level, moves);
  if (problem) throw new Refusal(422, problem);
  const map = JSON.stringify({ floor: level.floor, objects: level.objects, fences: level.fences });
  return { name, author, map, hash: await sha256(map), moves, steps: moves.length / 2 };
}

/** 決定放進哪個題庫。主線只有知道 MAIN_KEY 的人能放；沒有設定 MAIN_KEY 時誰都不行。 */
async function pickCategory(env, { category, mainKey }, fallback) {
  const picked = category ?? fallback;
  if (!CATEGORIES.includes(picked)) throw new Refusal(400, '沒有這個題庫。');
  if (picked === 'main') {
    if (!env.MAIN_KEY) throw new Refusal(403, '主線目前沒有開放上傳。');
    if (typeof mainKey !== 'string' || await sha256(mainKey) !== await sha256(env.MAIN_KEY)) throw new Refusal(403, '主線密碼不對。');
  }
  return picked;
}

const COLUMNS = 'seq, id, name, author, author_key, category, map, steps, best_steps, difficulty, created_at, updated_at';

function present(row, key) {
  return {
    id: row.id,
    author: row.author,
    category: row.category,
    steps: row.steps,
    bestSteps: row.best_steps ?? row.steps,
    difficulty: row.difficulty,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    mine: key !== null && row.author_key === key,
    level: { game: E.GAME, version: 1, name: row.name, ...JSON.parse(row.map) },
  };
}

const find = (env, id) => env.DB.prepare(`SELECT ${COLUMNS} FROM levels WHERE id = ?`).bind(id).first();

async function findMine(env, id, key) {
  const row = await find(env, id);
  if (!row) throw new Refusal(404, '找不到這個關卡，可能已經被刪除了。');
  if (row.author_key !== key) throw new Refusal(403, '只有作者可以修改這個關卡。');
  return row;
}

/** 執行寫入；地圖和別人的重複時，換成看得懂的錯誤。 */
async function write(env, statements) {
  try {
    return await env.DB.batch(statements);
  } catch (err) {
    if (/UNIQUE constraint failed: levels\.map_hash/.test(err.message)) {
      throw new Refusal(409, '線上已經有一模一樣的關卡了。');
    }
    throw err;
  }
}

async function list(env, url, key) {
  const category = url.searchParams.get('category');
  if (category !== null && !CATEGORIES.includes(category)) throw new Refusal(400, '沒有這個題庫。');
  const cursor = Number(url.searchParams.get('cursor')) || null;
  const mine = url.searchParams.get('mine') === '1';
  if (mine && !key) return json({ levels: [], next: null });
  const forward = category === 'main'; // 主線從第一關開始排
  const filters = [
    ...(cursor ? [[`seq ${forward ? '>' : '<'} ?`, cursor]] : []),
    ...(category ? [['category = ?', category]] : []),
    ...(mine ? [['author_key = ?', key]] : []),
  ];
  const { results } = await env.DB
    .prepare(`SELECT ${COLUMNS} FROM levels ${filters.length ? `WHERE ${filters.map(([sql]) => sql).join(' AND ')}` : ''} ORDER BY seq ${forward ? 'ASC' : 'DESC'} LIMIT ${PAGE + 1}`)
    .bind(...filters.map(([, value]) => value))
    .all();
  const rows = results.slice(0, PAGE);
  return json({ levels: rows.map((r) => present(r, key)), next: results.length > PAGE ? rows[PAGE - 1].seq : null });
}

async function route(request, env) {
  const url = new URL(request.url);
  const match = /^\/api\/levels(?:\/([\w-]{1,40})(\/solution)?)?$/.exec(url.pathname);
  if (!match) throw new Refusal(404, '沒有這個網址。');
  const id = match[1];
  const action = `${request.method} ${match[2] ? 'solution' : id ? 'one' : 'all'}`;

  if (action === 'GET all') return list(env, url, await authorKey(request, false));
  if (action === 'GET one') {
    const row = await find(env, id);
    if (!row) throw new Refusal(404, '找不到這個關卡，可能已經被刪除了。');
    return json(present(row, await authorKey(request, false)));
  }
  if (action === 'GET solution') return listSolutions(env, id);
  if (!['POST all', 'POST solution', 'PUT one', 'PATCH one', 'DELETE one'].includes(action)) throw new Refusal(405, '不支援這個操作。');

  const { success } = await env.WRITE_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
  if (!success) throw new Refusal(429, '操作太頻繁了，請過一分鐘再試。');
  if (action === 'POST solution') return submitSolution(env, id, await readBody(request));
  const key = await authorKey(request, true);

  if (action === 'DELETE one') {
    await findMine(env, id, key);
    await env.DB.prepare('DELETE FROM levels WHERE id = ? AND author_key = ?').bind(id, key).run();
    return json({ id });
  }

  const body = await readBody(request);
  if (action === 'PATCH one') {
    // 只給難度時可以不附名稱；兩個都沒有就當成漏填名稱
    const newName = body.name === undefined && body.difficulty !== undefined ? undefined : levelName(body.name);
    const newDifficulty = levelDifficulty(body.difficulty);
    const old = await findMine(env, id, key);
    const name = newName ?? old.name;
    const difficulty = newDifficulty === undefined ? old.difficulty : newDifficulty;
    await env.DB.prepare('UPDATE levels SET name = ?, difficulty = ?, updated_at = ? WHERE id = ? AND author_key = ?').bind(name, difficulty, Date.now(), id, key).run();
    return json({ id, name, difficulty });
  }
  const entry = await verify(body);
  const now = Date.now();
  if (action === 'PUT one') {
    const old = await findMine(env, id, key);
    const category = await pickCategory(env, body, old.category);
    const difficulty = levelDifficulty(body.difficulty, old.difficulty);
    // 地圖改了，或作者這次走得一樣短，就清掉之前比較短的解
    const keep = (column) => `${column} = CASE WHEN map_hash = ?5 AND best_steps < ?7 THEN ${column} END`;
    await write(env, [env.DB
      .prepare(`UPDATE levels SET category = ?1, name = ?2, author = ?3, map = ?4, map_hash = ?5, moves = ?6, steps = ?7, difficulty = ?8, updated_at = ?9,
        ${['best_moves', 'best_steps', 'best_by'].map(keep).join(', ')} WHERE id = ?10 AND author_key = ?11`)
      .bind(category, entry.name, entry.author, entry.map, entry.hash, entry.moves, entry.steps, difficulty, now, id, key)]);
    return json({ id });
  }
  const category = await pickCategory(env, body, 'community');
  const difficulty = levelDifficulty(body.difficulty, null);
  const newId = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const today = new Date(now).toISOString().slice(0, 10);
  // 兩句在同一個交易裡：額度用完就不會新增，真的新增了才計數
  const [added] = await write(env, [
    env.DB
      .prepare(`INSERT INTO levels (id, category, name, author, author_key, map, map_hash, moves, steps, difficulty, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE COALESCE((SELECT published FROM daily WHERE day = ?), 0) < ${DAILY_LIMIT}`)
      .bind(newId, category, entry.name, entry.author, key, entry.map, entry.hash, entry.moves, entry.steps, difficulty, now, now, today),
    env.DB
      .prepare('INSERT INTO daily (day, published) SELECT ?, 1 WHERE EXISTS (SELECT 1 FROM levels WHERE id = ?) ON CONFLICT (day) DO UPDATE SET published = published + 1')
      .bind(today, newId),
  ]);
  if (!added.meta.changes) throw new Refusal(429, '今天全站的發布名額已經用完了，請在台灣時間早上 8 點之後再試。');
  return json({ id: newId }, 201);
}

export default {
  fetch: (request, env) => answer(async () => await routeRooms(request, env) ?? route(request, env)),
};
