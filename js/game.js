/*
 * 一場遊戲的進行：接受步驟、復原與重新開始。AI 遊玩的後端和觀戰畫面都用這一份，
 * 所以只要傳送操作紀錄，兩邊就會得到一樣的盤面。沒有畫面相依，瀏覽器、Worker 與 Node 都能使用。
 *
 * game = { level, moves, states }：states[0] 是開局，states[i] 是走完 moves[i - 1] 之後。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.HaulingGame = factory(root.HaulingEngine);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';

  const UNDO = 'undo';
  const RESTART = 'restart';
  const IDLE = 30 * 60 * 1000; // 這麼久沒有操作，就當作中途停止
  const DIRS = Object.fromEntries(Object.keys(E.DIRS).map((dir) => [dir[0], dir]));
  const MONSTERS = { g: '哥布林', '^': '火龍', v: '火龍', '<': '火龍', '>': '火龍' };
  const DEATHS = { fire: '被火龍燒死', goblin: '被哥布林擊殺', water: '掉進水裡', door: '被門壓住', smash: '被打碎' };

  const create = (level) => ({ level, moves: [], states: [E.start(level)] });
  const now = (game) => game.states[game.states.length - 1];

  /** 執行一個操作。成功回傳 null；不能執行就回傳原因，game 不會改變。 */
  function act(game, action) {
    const state = now(game);
    if (state.won) return '已經通關了。';
    if (action === UNDO || action === RESTART) {
      if (!game.moves.length) return '已經在開局的位置了。';
      const keep = action === UNDO ? game.moves.length - 1 : 0;
      game.moves.length = keep;
      game.states.length = keep + 1;
      return null;
    }
    if (typeof action !== 'string' || !/^(?:[1-6][udlr]|0i)$/.test(action)) {
      return '看不懂這個操作。請用「英雄編號＋方向」，例如 1u，或 0i、undo、restart。';
    }
    if (state.lost) return '有英雄死亡，只能用 undo 回到上一步，或用 restart 重新開始。';
    const next = action === E.INTERACT ? E.interact(game.level, state) : E.move(game.level, state, action[0], DIRS[action[1]]);
    if (!next) return `${action} 走不動，盤面沒有改變。`;
    game.moves.push(action);
    game.states.push(next);
    return null;
  }

  const nameOf = (ch) => E.HERO_NAMES[ch] || MONSTERS[ch] || (E.isMirror(ch) ? '鏡子' : ch === 'T' ? '樹叢' : ch === 's' ? '石塊' : ch === 'd' ? '鑽石' : E.isLaser(ch) ? '雷射發射器' : '水晶');

  /** 剛才那一步死掉的英雄和怪物，例如 ['哥布林被火龍燒死']。 */
  function deaths(game) {
    const before = game.states[game.states.length - 2];
    if (!before) return [];
    const alive = new Set(before.pieces.filter((p) => p.alive).map((p) => p.id));
    return now(game).pieces.filter((p) => !p.alive && alive.has(p.id) && (E.isHero(p.ch) || E.isMonster(p.ch)))
      .map((p) => nameOf(p.ch) + DEATHS[p.death]);
  }

  /** 目前盤面的文字版，符號和關卡格式相同。 */
  function describe(game) {
    const { level } = game;
    const state = now(game);
    const objects = level.objects.map((row) => [...row].map((ch) => (ch === '#' ? ch : '.')));
    const alive = state.pieces.filter((p) => p.alive);
    const beams = E.findBeams(level, state.pieces, state.open);
    const unlocked = E.unlockedDoors(state.open);
    for (const p of alive) objects[p.y][p.x] = p.form;
    return {
      status: state.won ? 'won' : state.lost ? 'lost' : 'playing',
      steps: game.moves.length,
      moves: game.moves.join(''),
      objects: objects.map((row) => row.join('')),
      floor: level.floor.map((row, y) => [...row].map((ch, x) => (ch === '~' && !E.isWater(level, state.filled, x, y) ? '.' : ch)).join('')),
      fences: level.fences,
      openDoors: Object.keys(state.open).filter((c) => state.open[c] && level.floor.join('').includes(c.toUpperCase())).map((c) => c.toUpperCase()),
      crystals: alive.filter((p) => p.form !== p.ch && p.form === 'c').map((p) => ({ x: p.x, y: p.y, was: p.ch })),
      ...(alive.some((p) => p.form === 'T' && p.ch === 'd') && {
        diamondTrees: alive.filter((p) => p.form === 'T' && p.ch === 'd').map((p) => ({ x: p.x, y: p.y })),
      }),
      shielded: alive.filter((p) => state.shielded.includes(p.id)).map((p) => ({ x: p.x, y: p.y, hero: p.ch })),
      sunkenMirrors: state.pieces.filter((p) => p.sunk).map((p) => ({ x: p.x, y: p.y, was: p.ch })),
      ...(beams.length && {
        lasers: beams.map(({ color, from, cells }) => {
          const { x, y } = alive.find((p) => p.id === from);
          return { x, y, color: E.LASER_NAMES[color], lit: cells.map(([cx, cy]) => [cx, cy]) };
        }),
      }),
      ...(unlocked.length && { unlockedDoors: unlocked.map((cell) => ({ x: Number(cell.split(',')[0]), y: Number(cell.split(',')[1]) })) }),
      deaths: deaths(game),
    };
  }

  return { UNDO, RESTART, IDLE, create, now, act, deaths, describe, nameOf };
});
