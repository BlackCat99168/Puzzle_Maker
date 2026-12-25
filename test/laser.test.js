'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const G = require('../js/game.js');
const { solve } = require('../js/solver.js');

const level = (objects, floor, fences) => E.parseLevel({
  game: E.GAME, version: 1, name: 't', objects, floor: floor || objects.map((r) => '.'.repeat(r.length)), fences,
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
const after = (objects, moves, floor, fences) => { const lv = level(objects, floor, fences); return draw(lv, run(lv, moves)); };
const lit = (lv, state = E.start(lv)) => E.findBeams(lv, state.pieces, state.open).map((b) => b.cells.map(([x, y]) => `${x},${y}`).join(' '));

test('石塊可以推、拉、交換、帶著走，壓得住壓力板，也擋得住火焰', () => {
  assert.deepEqual(after(['1ss.'], '1r'), ['.1ss']);
  assert.deepEqual(after(['s2.'], '2r'), ['.s2']);
  assert.deepEqual(after(['3.s'], '3r'), ['s.3']);
  assert.deepEqual(after(['5s.'], '5r'), ['.5s']);
  assert.deepEqual(after(['>s.1.'], '1r'), ['>s..1']);
  const lv = level(['1s..'], ['..rR']);
  assert.equal(run(lv, '1r').open.r, true);
});
test('石塊落水填成地面，德魯伊變不了，鏡子照不到也看不穿', () => {
  const lv = level(['1s.'], ['..~']);
  assert.deepEqual(run(lv, '1r').filled, ['2,0']);
  assert.equal(after(['6s.'], '6r'), null);
  assert.equal(after(['...', '...', 'es1'], '0i'), null);
  assert.deepEqual(after(['1..', 's..', 'e.c'], '0i'), null, '石塊擋住上面，右邊的水晶照樣反射，但落點被石塊擋住');
});

test('光穿過牆壁、樹叢、水晶、英雄、怪物、柵欄和水，被石塊和發射器擋住', () => {
  assert.deepEqual(lit(level(['B#Tc1g..s.'], ['......~...'], { v: ['xxxxxxxxx'], h: [] })), ['1,0 2,0 3,0 4,0 5,0 6,0 7,0']);
  assert.deepEqual(lit(level(['B..A'])), ['1,0 2,0', '']);
  assert.deepEqual(lit(level(['B...'], ['..R.'])), ['1,0'], '關著的門擋住光');
  assert.deepEqual(lit(level(['B...', 'c...'], ['..R.', 'r...'])), ['1,0 2,0 3,0'], '開著的門不擋');
});
test('光在鏡面轉彎，鏡子背面擋住，繞一圈會停在發射器', () => {
  assert.deepEqual(lit(level(['...', '...', 'B.q'])), ['1,2 2,1 2,0']);
  assert.deepEqual(lit(level(['B.e'])), ['1,0']);
  assert.deepEqual(lit(level(['x.z', 'A..', 'e.q'])), ['1,0 2,1 1,2']);
});

test('紅光：撞門永久打開，也包含怪物門；沒有紅光就撞不開', () => {
  const lv = level(['B1..'], ['..R.']);
  const s = run(lv, '1r');
  assert.deepEqual(draw(lv, s), ['B1..'], '自己不動');
  assert.deepEqual(E.unlockedDoors(s.open), ['2,0']);
  assert.deepEqual(after(['B1..'], '1r1r1r', ['..R.']), ['B..1']);
  assert.equal(after(['.1..'], '1r', ['..R.']), null);
  assert.deepEqual(after(['B4...', '##.#g'], '4r4r', ['..M..', '.....']), ['B.4..', '##.#g']);
  assert.deepEqual(after(['B..5..'], '5r5r', ['....R.']), ['B...5.']);
  assert.equal(after(['B1..'], '1r', ['..R.'], { v: ['.x.'], h: [] }), null, '隔著柵欄撞不到');
});
test('紅光打開的門，放開壓力板也不會關上', () => {
  const lv = level(['B1..', '....', '2...'], ['..R.', '....', 'r...']);
  assert.equal(run(lv, '1r2r').lost, true, '壓力板打開的門，鬆開就壓死人');
  assert.equal(run(lv, '2r1r1r2r').lost, false, '紅光打開的門不會再關上');
});

test('綠光：走進牆壁；在牆裡沒有綠光就卡住，連旁邊的空地也走不過去', () => {
  assert.deepEqual(after(['F1##.'], '1r1r1r'), ['F.##1']);
  assert.equal(after(['F1T.'], '1r'), null);
  assert.equal(after(['.1#.'], '1r'), null);
  const out = level(['.....', '..#..', '.F1#.', '..#..']);
  assert.ok(run(out, '1u'), '出發時被照到就能進牆');
  for (const d of 'udlr') assert.equal(run(out, `1u1${d}`), null, `在牆裡沒有光，不能往 ${d} 走`);
  assert.equal(run(level(['..#..', '..#..', '.F1..']), '1u1u'), null, '沒有光就不能再走進另一面牆');
});
test('卡在牆裡的隊友搬不動；綠光再照到就能走', () => {
  const warrior = (s) => { const p = s.pieces.find((q) => q.ch === '1'); return [p.x, p.y]; };
  assert.deepEqual(warrior(run(level(['.....', '..#..', '.F1..', '..5..']), '1u5r')), [2, 1], '詩人帶不走');
  assert.deepEqual(warrior(run(level(['...', '.2.', '.#.', 'F1.']), '1u2u')), [1, 2], '盜賊拉不走');
  const lv = level(['.....', '2....', '..#..', 'F.1..']);
  assert.equal(run(lv, '1u1u'), null);
  assert.deepEqual(warrior(run(lv, '1u2d2u1u')), [2, 1], '盜賊把發射器拉到同一列，戰士就能走出來');
});
test('綠光：被照到的水晶能推進牆裡，沒照到的不行；石塊不受影響', () => {
  const inWall = (objects) => run(level(objects), '1r')?.pieces.find((p) => p.ch !== '1' && p.ch !== 'F').x;
  assert.equal(inWall(['F1c#']), 3);
  assert.equal(after(['F1s#'], '1r'), null);
  assert.equal(after(['.1c#'], '1r'), null);
});
test('牆裡不會被怪物攻擊，牆裡的怪物也打不到外面', () => {
  assert.equal(run(level(['.F1#g']), '1r').lost, false);
  const lv = level(['F1g#..', '......']);
  const s = run(lv, '1r'); // 哥布林被推進牆裡，戰士就在旁邊
  assert.equal(s.pieces.find((p) => p.ch === 'g').x, 3);
  assert.equal(s.lost, false);
});

test('黃光：正前方任何能移動的東西都會打碎，推得動也一樣，自己不動', () => {
  for (const h of '123456') {
    for (const ch of ['s', 'c', 'e', 'A', 'g']) {
      assert.deepEqual(after([`J.${h}${ch}..`], `${h}r`), [`J.${h}...`], h + ch);
    }
  }
  assert.deepEqual(after(['J1cc.'], '1r'), ['J1.c.'], '只打碎最近的一個');
  assert.deepEqual(after(['J.1.c.'], '1r'), ['J..1c.'], '沒有緊鄰就照平常走');
  assert.deepEqual(after(['J3.c'], '3r'), ['Jc.3'], '沒有緊鄰就照樣交換');
  assert.deepEqual(after(['J6T'], '6r'), ['J6c'], '樹叢打不碎，照樣變化');
  assert.equal(after(['J2T.'], '2r'), null);
  assert.equal(after(['.2s.'], '2r'), null);
  assert.equal(after(['J1s'], '1r', undefined, { v: ['.x'], h: [] }), null);
});
test('黃光優先於青光、橘光和詩人的能量場', () => {
  assert.deepEqual(after(['J.2c..P'], '2r'), ['J.2...P']);
  assert.deepEqual(after(['J.4c..Y'], '4r'), ['J.4...Y']);
  assert.deepEqual(after(['J..5c..', '..c....'], '5r'), ['J..5...', '..c....'], '詩人沒有走，能量場就沒有作用');
});
test('黃光：打碎怪物會打開怪物門，打碎英雄算失敗', () => {
  const s = run(level(['J2g.'], ['...M']), '2r');
  assert.equal(s.open.m, true);
  assert.equal(s.lost, false);
  const game = G.create(level(['J23.']));
  assert.equal(G.act(game, '2r'), null);
  assert.deepEqual([G.describe(game).status, G.describe(game).deaths], ['lost', ['法師被打碎']]);
});

test('青光：任何英雄都能推一個物件，戰士仍然推整排', () => {
  for (const h of '23456') { // 發射器離遠一點，才不會被拉走或帶走
    assert.deepEqual(after([`N..${h}c.`], `${h}r`), [`N...${h}c`], h);
    if (h !== '5') assert.equal(after([`N..${h}cc.`], `${h}r`), null, h);
  }
  assert.deepEqual(after(['N1cc.'], '1r'), ['N.1cc']);
  assert.deepEqual(after(['Nc2c.'], '2r'), ['N.c2c'], '盜賊同時推和拉');
  assert.deepEqual(after(['N3.c'], '3r'), ['Nc.3'], '沒有緊鄰就照樣交換');
  assert.deepEqual(after(['N6T'], '6r'), ['N6c'], '樹叢推不動，照樣變化');
});

test('紫光：順著光到終點，逆著光到發射器前面，途中的東西都越過', () => {
  assert.deepEqual(after(['R1.#c.s'], '1r'), ['R..#c1s']);
  assert.deepEqual(after(['R..T1'], '1l'), ['R1.T.']);
  assert.equal(after(['R1..c'], '1r'), null, '終點有東西');
  assert.equal(after(['R1..#'], '1r'), null, '終點是牆');
  assert.deepEqual(after(['R1...', '.....'], '1d'), ['R....', '.1...'], '橫著走不受影響');
  assert.deepEqual(after(['....', '....', 'R1.q'], '1r'), ['...1', '....', 'R..q'], '跟著鏡子轉彎');
});
test('紫光：推被照到的水晶，水晶飛到終點，英雄只走一格', () => {
  assert.deepEqual(after(['R1c...'], '1r'), ['R.1..c']);
  assert.deepEqual(after(['R1s...'], '1r'), ['R.1s..']);
});
test('紫光：照到的東西浮在水上，光被擋住就落水', () => {
  const lv = level(['R1....', '...s..', '...4..'], ['..~~~~', '......', '......']);
  const s = run(lv, '1r');
  assert.equal(s.lost, false);
  assert.equal(s.pieces.find((p) => p.ch === '1').x, 5);
  const crystal = level(['R1c...'], ['...~~~']);
  const c = run(crystal, '1r');
  assert.deepEqual([draw(crystal, c), c.filled], [['R.1..c'], []]);
  const pulled = level(['R1c...', '2.....', '......'], ['...~~~', '......', '......']);
  const t = run(pulled, '1r2d'); // 盜賊把發射器拉走
  assert.deepEqual([draw(pulled, t)[0], t.filled], ['..1...', ['5,0']]);
});

test('橘光：剛好走兩格，跳過中間；第二格進不去就不動；兩道橘光也只走兩格', () => {
  assert.deepEqual(after(['W1...'], '1r'), ['W..1.']);
  assert.deepEqual(after(['W1#..'], '1r'), ['W.#1.']);
  assert.equal(after(['W1.#.'], '1r'), null);
  assert.equal(after(['W1.'], '1r'), null);
  assert.deepEqual(after(['W1...Y'], '1r'), ['W..1.Y']);
  assert.deepEqual(after(['W4c..'], '4r'), ['W.c4.'], '推不了的英雄直接跳過');
  assert.deepEqual(after(['W1..'], '1r', ['..~.']), ['W..1']);
  assert.equal(after(['W1..'], '1r', ['...~']), null, '落點是水就不走');
});
test('橘光：推、拉和詩人', () => {
  assert.deepEqual(after(['W1c..'], '1r'), ['W..1c']);
  assert.deepEqual(after(['W1.c.', '.....'], '1r'), null, '落點的東西也要推兩格，出了地圖就不動');
  assert.deepEqual(after(['W1.c..'], '1r'), ['W..1.c']);
  assert.deepEqual(after(['Wc2..'], '2r'), ['W..c2']);
  const lv = level(['W5....', '.c....']);
  assert.deepEqual(draw(lv, run(lv, '5r')), ['.W.5..', '..c...'], '沒照到的只走一格');
});

test('雷射不影響鏡子的互動；發射器可以移動，落水就熄滅', () => {
  assert.deepEqual(after(['..', '..', 'eF'], '0i'), null);
  assert.deepEqual(after(['1A..'], '1r'), ['.1A.']);
  const lv = level(['1B.'], ['..~']);
  const s = run(lv, '1r');
  assert.deepEqual([lit(lv, s), s.filled, draw(lv, s)], [[], [], ['.1.']]);
});

test('求解與文字盤面支援雷射', () => {
  const lv = level(['B1..'], ['..R*']);
  assert.equal(solve(lv).moves, '1r1r1r');
  const game = G.create(lv);
  assert.equal(G.act(game, '1r'), null);
  const view = G.describe(game);
  assert.deepEqual(view.lasers, [{ x: 0, y: 0, color: '紅', lit: [[1, 0], [2, 0], [3, 0]] }]);
  assert.deepEqual(view.unlockedDoors, [{ x: 2, y: 0 }]);
  assert.equal(G.nameOf('s'), '石塊');
});

test('設計檢查：有紅光時，沒有壓力板的門不算問題', () => {
  const texts = (row) => E.check(level([row], ['..R*'])).map((i) => i.text).join();
  assert.match(texts('.1..'), /永遠不會打開/);
  assert.doesNotMatch(texts('B1..'), /永遠不會打開/);
});
