'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const G = require('../js/game.js');
const { solve } = require('../js/solver.js');

const level = (objects, floor) => E.parseLevel({
  game: E.GAME, version: 1, name: 't', objects, floor: floor || objects.map((r) => '.'.repeat(r.length)),
});
const DIR = { u: 'up', d: 'down', l: 'left', r: 'right' };
/** 走完 moves（例如 '1r1u'）之後的狀態；有一步走不動就是 null。 */
function run(lv, moves) {
  let s = E.start(lv);
  for (let i = 0; s && i < moves.length; i += 2) {
    s = moves[i] === '0' ? E.interact(lv, s) : E.move(lv, s, moves[i], DIR[moves[i + 1]]);
  }
  return s;
}
function draw(lv, state) {
  if (!state) return null;
  const rows = lv.objects.map((r) => [...r].map((c) => (c === '#' ? c : '.')));
  for (const p of state.pieces) if (p.alive) rows[p.y][p.x] = p.form;
  return rows.map((r) => r.join(''));
}
const lit = (lv, moves = '') => { const s = run(lv, moves); return E.findBeams(lv, s.pieces, s.open).map((b) => b.cells.length); };

test('除了雷射和底座，鑽石的行為和水晶相同', () => {
  // 每一列都用水晶和鑽石各走一次，結果必須一樣
  const cases = [
    [['1cc..'], '1r'], [['c2..'], '2r'], [['3..c'], '3r'], [['5.c..'], '5r'], [['6c..'], '6r'], [['6c..'], '6r6r'],
    [['1c..'], '1r1r', ['..~.']], [['1c..'], '1r', ['..rR']], [['>c1.'], '1r'], [['...', '...', 'e.c'], '0i'],
    [['c..1', '....', 'e...'], '0i'], [['V1c...'], '1r'], [['I1c.'], '1r'],
    [['#...', '1c..'], '1r', ['....', '..Rr']],
  ];
  for (const [objects, moves, floor] of cases) {
    const [crystal, diamond] = ['c', 'd'].map((gem) => {
      const lv = level(objects.map((r) => r.replaceAll('c', gem)), floor);
      const s = run(lv, moves);
      return s && [draw(lv, s).map((r) => r.replaceAll('d', 'c')), s.filled, s.open, s.lost];
    });
    assert.deepEqual(diamond, crystal, `${objects} ${moves}`);
  }
});

test('雷射穿不過鑽石和發射器，它們也得不到效果', () => {
  assert.deepEqual(lit(level(['B..d..'])), [2]);
  assert.deepEqual(lit(level(['B..c..'])), [5], '水晶照樣穿過');
  for (const emitter of Object.keys(E.LASERS)) assert.equal(lit(level([`B..${emitter}..`]))[0], 2, emitter);
  const tree = level(['B..d..', '...6..']);
  assert.deepEqual(lit(tree, '6u'), [5], '變成樹叢就照得穿');
  const blocked = (objects, moves, floor) => { const lv = level(objects, floor); return draw(lv, run(lv, moves)); };
  assert.equal(blocked(['F1d#..'], '1r'), null, '綠光照不到鑽石，推不進牆裡');
  assert.deepEqual(blocked(['R1d...'], '1r'), ['R.1d..'], '紫光照不到鑽石，只推一格');
  assert.deepEqual(blocked(['R1..d.'], '1r'), ['R..1d.'], '紫光的終點在鑽石前面');
});

test('鑽石變成樹叢後，再撞一次變回鑽石', () => {
  const lv = level(['6d.']);
  assert.deepEqual(draw(lv, run(lv, '6r')), ['6T.']);
  assert.deepEqual(draw(lv, run(lv, '6r6r')), ['6d.']);
});

test('所有底座都填滿鑽石，雷射才會發光；鑽石移開就熄滅', () => {
  const lv = level(['B....', '1d...', '2d...'], ['.....', '..o..', '..o..']);
  assert.deepEqual(lit(lv), [0]);
  assert.deepEqual(lit(lv, '1r'), [0], '只填了一個');
  const both = level(['B....', '1d...', '.d...'], ['.....', '..o..', '.o...']);
  assert.deepEqual(lit(both, '1r'), [4]);
  assert.deepEqual(lit(both, '1r1r'), [0]);
  assert.deepEqual(lit(level(['B....'])), [4], '沒有底座就一直發光');
});

test('水晶、英雄和變成樹叢的鑽石都不能填底座', () => {
  assert.deepEqual(lit(level(['B...', 'c...'], ['....', 'o...'])), [0]);
  assert.deepEqual(lit(level(['B...', '1...'], ['....', 'o...'])), [0]);
  const lv = level(['B...', '6d..'], ['....', '.o..']);
  assert.deepEqual([lit(lv), lit(lv, '6r'), lit(lv, '6r6r')], [[3], [0], [3]]);
});

test('雷射效果以這一步開始時的底座為準', () => {
  const lv = level(['B2..', '1d..'], ['..R*', '..o*']);
  assert.equal(run(lv, '2r'), null, '沒有光，撞不開門');
  assert.deepEqual(E.unlockedDoors(run(lv, '1r2r').open), ['2,0']);
});

test('紫光因為鑽石離開底座而熄滅時，浮在水上的英雄會淹死', () => {
  const lv = level(['R2..', '1d..'], ['..~~', '.o..']);
  assert.equal(run(lv, '2r').lost, false);
  assert.equal(run(lv, '2r1r').lost, true);
});

test('求解、文字盤面與設計檢查支援鑽石底座', () => {
  const lv = level(['B2...', '1d...'], ['..R.*', '..o.*']);
  const { moves } = solve(lv);
  assert.equal(E.checkProof(lv, moves), null);
  const game = G.create(level(['B...', '6d..'], ['....', '.o..']));
  assert.deepEqual([G.describe(game).lasers[0].lit.length, G.describe(game).diamondTrees], [3, undefined]);
  assert.equal(G.act(game, '6r'), null);
  assert.deepEqual([G.describe(game).lasers[0].lit, G.describe(game).diamondTrees], [[], [{ x: 1, y: 1 }]]);
  assert.equal(G.nameOf('d'), '鑽石');
  const texts = (row, floor) => E.check(level([row], [floor])).map((i) => i.text).join();
  assert.match(texts('1d.', '.o*'), /沒有雷射/);
  assert.match(texts('1dB..', '.o.o*'), /2 個鑽石底座，但只有 1 顆鑽石/);
  assert.doesNotMatch(texts('1dB..', '.o..*'), /鑽石/);
});
