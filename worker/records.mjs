/*
 * 直播紀錄：最近 30 天的房間列表。
 *
 *   GET /api/rooms?mine=1&level=&model=&result=&sort=&page=&facets=1
 *
 * 公開紀錄只列出已經開始的房間，才不會在 AI 準備好之前洩漏它要玩哪一關。
 */
import G from '../js/game.js';
import { Refusal, authorKey, json } from './http.mjs';

export const KEEP = 30 * 24 * 60 * 60 * 1000; // 房間和紀錄保留 30 天
const PAGE = 30;
const LIVE = "(status IN ('waiting', 'playing', 'lost') AND last_at > ?)";
const RESULTS = {
  live: LIVE,
  won: "status = 'won'",
  failed: `(status != 'won' AND NOT ${LIVE})`,
};
// 比較成績時，沒通關的排在後面
const SORTS = {
  new: `${LIVE} DESC, created_at DESC`,
  time: "status = 'won' DESC, last_at - ready_at, created_at",
  steps: "status = 'won' DESC, steps, last_at - ready_at, created_at",
};

export async function listRecords(request, env, url) {
  const query = url.searchParams;
  const key = await authorKey(request, false);
  const mine = query.get('mine') === '1';
  if (mine && !key) return json({ records: [], next: null, levels: [], models: [] });
  const now = Date.now();
  const idle = now - G.IDLE;

  const scope = [
    ['created_at > ?', now - KEEP],
    mine ? ['owner = ?', key] : ['public = 1 AND ready_at IS NOT NULL'],
  ];
  const result = query.get('result') || '';
  const sort = query.get('sort') || 'new';
  if ((result && !Object.hasOwn(RESULTS, result)) || !Object.hasOwn(SORTS, sort)) throw new Refusal(400, '沒有這種篩選或排序。');
  const page = Math.min(1000, Math.max(0, Math.floor(Number(query.get('page')) || 0)));
  const filters = [
    ...scope,
    ...(query.get('level') ? [['level_hash = ?', query.get('level')]] : []),
    ...(query.get('model') ? [['model = ?', query.get('model')]] : []),
    ...(result ? [[RESULTS[result], ...(result === 'won' ? [] : [idle])]] : []),
  ];
  const where = (list) => list.map(([sql]) => sql).join(' AND ');
  const values = (list) => list.flatMap(([, ...rest]) => rest);

  const statements = [env.DB
    .prepare(`SELECT * FROM rooms WHERE ${where(filters)} ORDER BY ${SORTS[sort]} LIMIT ${PAGE + 1} OFFSET ${page * PAGE}`)
    .bind(...values(filters), ...(sort === 'new' ? [idle] : []))];
  if (query.get('facets') === '1') { // 篩選選單的內容，打開分頁時才需要
    statements.push(
      env.DB.prepare(`SELECT level_hash AS hash, MAX(level_name) AS name FROM rooms WHERE ${where(scope)} GROUP BY level_hash ORDER BY name`).bind(...values(scope)),
      env.DB.prepare(`SELECT DISTINCT model FROM rooms WHERE ${where(scope)} AND model != '' ORDER BY model`).bind(...values(scope)),
    );
  }
  const [rows, levels, models] = await env.DB.batch(statements);
  return json({
    records: rows.results.slice(0, PAGE).map((r) => present(r, key, idle)),
    next: rows.results.length > PAGE ? page + 1 : null,
    ...(levels && { levels: levels.results, models: models.results.map((r) => r.model) }),
  });
}

/** status：waiting 還沒開始、playing 進行中、won 通關、stopped 中途停止、ended 次數用完。 */
function present(row, key, idle) {
  const stale = row.last_at <= idle;
  const mine = key !== null && row.owner === key;
  const status = ['won', 'ended'].includes(row.status) ? row.status : stale ? 'stopped' : row.status === 'waiting' ? 'waiting' : 'playing';
  return {
    id: row.id,
    level: { name: row.level_name, hash: row.level_hash },
    model: row.model,
    aiModel: row.ai_model,
    status,
    steps: row.steps,
    actions: row.actions,
    misses: row.misses,
    createdAt: row.created_at,
    time: row.ready_at === null ? null : (status === 'playing' ? Date.now() : row.last_at) - row.ready_at,
    mine,
    ...(mine && { public: row.public === 1 }),
  };
}
