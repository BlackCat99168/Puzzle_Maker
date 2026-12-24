/* 每一關目前最短的解。比作者短才會存，所以平常通關不會寫入資料庫。 */
import E from '../js/engine.js';
import { Refusal, json } from './http.mjs';

const NOT_FOUND = '找不到這個關卡，可能已經被刪除了。';

/** 條件寫在同一句裡，同時有人送來時也只會越來越短。best 是 [步驟, 步數, 誰走的]。 */
const improve = (env, where, best, ...rest) => env.DB
  .prepare(`UPDATE levels SET best_moves = ?1, best_steps = ?2, best_by = ?3 WHERE steps > ?2 AND (best_steps IS NULL OR best_steps > ?2) AND ${where}`)
  .bind(...best, ...rest).run();

/** 目前知道的解，最短的在前：[{ moves, by }]，by 是 player、ai 或 author。 */
export async function listSolutions(env, id) {
  const row = await env.DB.prepare('SELECT moves, best_moves, best_by FROM levels WHERE id = ?').bind(id).first();
  if (!row) throw new Refusal(404, NOT_FOUND);
  return json({
    solutions: [...(row.best_moves ? [{ moves: row.best_moves, by: row.best_by }] : []), { moves: row.moves, by: 'author' }],
  });
}

/** 玩家通關後送來的步驟。沒有比較短就不用重播，省下運算時間。 */
export async function submitSolution(env, id, { moves }) {
  if (typeof moves !== 'string' || !moves) throw new Refusal(400, '缺少通關步驟。');
  const row = await env.DB.prepare('SELECT map, map_hash, steps, best_steps FROM levels WHERE id = ?').bind(id).first();
  if (!row) throw new Refusal(404, NOT_FOUND);
  const best = row.best_steps ?? row.steps;
  const steps = moves.length / 2;
  if (steps >= best) return json({ improved: false, bestSteps: best });
  const problem = E.checkProof(E.parseLevel({ game: E.GAME, version: 1, ...JSON.parse(row.map) }), moves);
  if (problem) throw new Refusal(422, problem);
  // 重播期間作者可能改了地圖，所以連地圖一起比對
  const { meta } = await improve(env, 'id = ?4 AND map_hash = ?5', [moves, steps, 'player'], id, row.map_hash);
  return json(meta.changes ? { improved: true, bestSteps: steps } : { improved: false, bestSteps: best });
}

/** AI 直播通關了。伺服器自己走過每一步，不用再驗證；沒有公開的直播不採用，因為解答會被別人看到。 */
export async function submitRoom(env, roomId, moves) {
  await improve(env, 'map_hash = (SELECT level_hash FROM rooms WHERE id = ?4 AND public = 1)', [moves.join(''), moves.length, 'ai'], roomId);
}
