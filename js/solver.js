/*
 * 求解工具：用廣度優先搜尋找出最短的通關步驟，也能檢查現成的步驟。只在 Node 執行，網頁不會載入。
 *
 *   node solver.js level.json [最多搜尋幾個狀態]
 *
 * level.json 可以是單純的地圖，或 { level, author, category, moves }。
 * 有 moves 就檢查它；沒有就求解。標準輸出是可以直接匯入網站或上傳的 JSON，說明文字印在標準錯誤。
 */
'use strict';
const E = require('./engine.js');

const LIMIT = 500000;

/** 決定之後會怎麼發展的一切。分身的編號和死掉的怪物不影響，所以不算進去；護盾只有在有水的關卡才有差別。 */
const keyOf = (state, water) => `${state.pieces.filter((p) => p.alive).map((p) => `${p.form}${p.ch}${p.x},${p.y}${water && state.shielded.includes(p.id) ? '!' : ''}`).sort().join(' ')}/${[...state.filled].sort().join(' ')}`;

/**
 * 回傳 { moves, explored, complete }。moves 是最短解，找不到時是 null；
 * 這時 complete 為 true 代表確定無解，false 代表超過搜尋上限，還不知道。
 */
function solve(level, limit = LIMIT) {
  const first = E.start(level);
  const objects = level.objects.join('');
  const actions = Object.keys(E.HEROES).filter((h) => objects.includes(h))
    .flatMap((h) => Object.keys(E.DIRS).map((dir) => [E.encodeMove(h, dir), (s) => E.move(level, s, h, dir)]));
  if ([...objects].some(E.isMirror)) actions.push([E.INTERACT, (s) => E.interact(level, s)]);

  const water = level.floor.some((row) => row.includes('~'));
  const seen = new Set([keyOf(first, water)]);
  const states = [first];
  const from = [-1];
  const by = [''];
  for (let i = 0; i < states.length; i++) {
    const state = states[i];
    states[i] = null; // 展開過就不再需要，省記憶體
    for (const [code, act] of actions) {
      const next = act(state);
      if (!next || next.lost) continue;
      const key = keyOf(next, water);
      if (seen.has(key)) continue;
      if (next.won) {
        let moves = code;
        for (let j = i; j > 0; j = from[j]) moves = by[j] + moves;
        return { moves, explored: seen.size, complete: true };
      }
      if (seen.size >= limit) return { moves: null, explored: seen.size, complete: false };
      seen.add(key);
      states.push(next);
      from.push(i);
      by.push(code);
    }
  }
  return { moves: null, explored: seen.size, complete: true };
}

function main([file, limit]) {
  const say = (text) => console.error(text);
  if (!file) throw new Error('用法：node solver.js level.json [最多搜尋幾個狀態]');
  const data = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  const bundle = data.level ? data : { level: data };
  const level = E.parseLevel(bundle.level);
  for (const issue of E.check(level)) say(`${issue.level === 'error' ? '錯誤' : '提醒'}：${issue.text}`);
  let { moves } = bundle;
  if (moves === undefined) {
    const result = solve(level, Number(limit) || LIMIT);
    if (!result.moves) {
      throw new Error(result.complete ? '這個關卡無解。' : `搜尋了 ${result.explored} 個狀態還沒有找到解，請縮小地圖、減少物件，或提高上限。`);
    }
    moves = result.moves;
    say(`最短解 ${moves.length / 2} 步，搜尋了 ${result.explored} 個狀態。`);
  }
  const problem = E.checkProof(level, moves);
  if (problem) throw new Error(problem);
  say('驗證通過。');
  console.log(JSON.stringify({ author: 'AI', category: 'ai', ...bundle, level, moves }, null, 2));
}

module.exports = { solve };
if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
