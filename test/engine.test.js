'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const samples = require('../js/samples.js');

const level = (objects, floor) => E.parseLevel({
  game: E.GAME, version: 1, name: 't', objects, floor: floor || objects.map((r) => '.'.repeat(r.length)),
});
/** 依序行動後，把活著的物件畫回字串。 */
function play(lv, ...steps) {
  let s = E.start(lv);
  for (const [h, d] of steps) s = E.move(lv, s, h, d) || s;
  const rows = lv.objects.map((r) => [...r].map((c) => (E.isSolid(c) ? c : '.')));
  for (const p of s.pieces) if (p.alive) rows[p.y][p.x] = p.ch;
  return { rows: rows.map((r) => r.join('')), state: s };
}
const after = (row, hero, dir, floor) => play(level([row], floor && [floor]), [hero, dir]).rows[0];

test('戰士推動任意數量的相連物件，包含英雄', () => {
  assert.equal(after('1cccc.', '1', 'right'), '.1cccc');
  assert.equal(after('1c23.', '1', 'right'), '.1c23');
  assert.equal(after('1c.c.', '1', 'right'), '.1cc.');
});
test('戰士推不動時整排都不動', () => {
  assert.equal(after('1cc#', '1', 'right'), '1cc#');
  assert.equal(after('1ccT.', '1', 'right'), '1ccT.');
  assert.equal(after('1cc', '1', 'right'), '1cc');
  assert.equal(after('1c..', '1', 'right', '..R.'), '1c..');
});
test('戰士不會拉東西', () => assert.equal(after('c1.', '1', 'right'), 'c.1'));
test('盜賊移動時一定拉動正後方的一個物件，但不能推', () => {
  assert.equal(after('c2.', '2', 'right'), '.c2');
  assert.equal(after('cc2.', '2', 'right'), 'c.c2');
  assert.equal(after('12.', '2', 'right'), '.12');
  assert.equal(after('c2c.', '2', 'right'), 'c2c.');
  assert.equal(after('c.2.', '2', 'right'), 'c..2');
});
test('法師和直線上第一個物件交換，距離不限', () => {
  assert.equal(after('3...c.c', '3', 'right'), 'c...3.c');
  assert.equal(after('3c', '3', 'right'), 'c3');
  assert.equal(after('3..1', '3', 'right'), '1..3');
});
test('法師的視線被牆壁、樹叢、關著的門擋住，此時改為走一步', () => {
  assert.equal(after('3..#c', '3', 'right'), '.3.#c');
  assert.equal(after('3..Tc', '3', 'right'), '.3.Tc');
  assert.equal(after('3...c', '3', 'right', '..R..'), '.3..c');
  assert.equal(after('3Tc', '3', 'right'), '3Tc');
});
test('法師的視線可以穿過開著的門', () => {
  assert.deepEqual(play(level(['3..c', '1...'], ['.R..', 'r...']), ['3', 'right']).rows, ['c..3', '1...']);
});
/** 在 (x, y) 的右側或下側加上鐵柵欄。 */
const fence = (lv, kind, x, y) => E.setFence(lv, { kind, x, y }, true);
const afterFence = (row, hero, dir, x) => play(fence(level([row]), 'v', x, 0), [hero, dir]).rows[0];

test('英雄不能走過鐵柵欄，四個方向都一樣', () => {
  for (const h of ['1', '2', '3']) {
    assert.equal(afterFence(`${h}.`, h, 'right', 0), `${h}.`);
    assert.equal(afterFence(`.${h}`, h, 'left', 0), `.${h}`);
    assert.deepEqual(play(fence(level([h, '.']), 'h', 0, 0), [h, 'down']).rows, [h, '.']);
    assert.deepEqual(play(fence(level(['.', h]), 'h', 0, 0), [h, 'up']).rows, ['.', h]);
  }
});
test('鐵柵欄只擋住那一條邊', () => {
  assert.equal(afterFence('.1.', '1', 'right', 0), '..1');
  assert.deepEqual(play(fence(level(['1.', '..']), 'v', 0, 0), ['1', 'down']).rows, ['..', '1.']);
});
test('戰士推的整排只要有一個要跨過鐵柵欄就不動', () => {
  for (const x of [0, 1, 2]) assert.equal(afterFence('1cc.', '1', 'right', x), '1cc.');
  assert.equal(afterFence('1cc..', '1', 'right', 3), '.1cc.');
});
test('盜賊拉不動柵欄另一邊的物件，但自己可以走開', () => {
  assert.equal(afterFence('c2.', '2', 'right', 0), 'c.2');
});
test('法師的魔法可以穿越鐵柵欄，沒有目標時走路仍會被擋', () => {
  assert.equal(afterFence('3.c', '3', 'right', 0), 'c.3');
  assert.equal(afterFence('3c', '3', 'right', 0), 'c3');
  assert.equal(afterFence('3..', '3', 'right', 0), '3..');
  assert.equal(afterFence('3..', '3', 'right', 1), '.3.');
});
test('調整大小時鐵柵欄跟著內容移動', () => {
  let lv = fence(fence(level(['1.', '..']), 'v', 0, 0), 'h', 1, 0);
  lv = E.resize(E.resize(lv, 'left', 1), 'top', 1);
  assert.deepEqual(lv.fences, { v: ['..', '.x', '..'], h: ['...', '..x'] });
  lv = E.resize(E.resize(lv, 'right', -1), 'bottom', -1);
  assert.deepEqual(lv.fences, { v: ['.', '.'], h: ['..'] });
  assert.deepEqual(E.parseLevel(lv), lv);
});
test('沒有鐵柵欄欄位的舊關卡可以匯入，大小不符的會被拒絕', () => {
  const lv = level(['1.', '..']);
  assert.deepEqual(lv.fences, { v: ['.', '.'], h: ['..'] });
  for (const fences of [null, {}, { v: ['.'], h: ['..'] }, { v: ['.', '?'], h: ['..'] }]) {
    assert.throws(() => E.parseLevel({ ...lv, fences }));
  }
});
test('同色壓力板要全部壓住，門才會開', () => {
  assert.equal(E.start(level(['1c.'], ['rrR'])).open.r, true);
  assert.equal(E.start(level(['1..'], ['rrR'])).open.r, false);
  assert.equal(E.start(level(['1..'], ['..R'])).open.r, false);
});
test('門關上時水晶會碎掉', () => {
  const { rows, state } = play(level(['1..', '.c.'], ['r..', '.R.']), ['1', 'right']);
  assert.deepEqual(rows, ['.1.', '...']);
  assert.equal(state.lost, false);
});
test('門關上時壓住英雄即失敗，之後不能再行動', () => {
  const lv = level(['1..', '.2.'], ['r..', '.R.']);
  const { state } = play(lv, ['1', 'right']);
  assert.equal(state.lost, true);
  assert.equal(state.pieces.find((p) => p.ch === '2').death, 'door');
  assert.equal(E.move(lv, state, '1', 'right'), null);
});
test('盜賊離開壓力板時把水晶拉上去，門維持打開', () => {
  const { rows, state } = play(level(['c2..'], ['.rR.']), ['2', 'right']);
  assert.equal(rows[0], '.c2.');
  assert.equal(state.open.r, true);
});
test('哥布林擊殺上下左右相鄰的英雄，斜角不會', () => {
  for (const [rows, dir] of [[['1..g'], 'right'], [['g..1'], 'left'], [['1', '.', '.', 'g'], 'down'], [['g', '.', '.', '1'], 'up']]) {
    const near = play(level(rows), ['1', dir]).state;
    assert.equal(near.lost, false);
    const hit = play(level(rows), ['1', dir], ['1', dir]).state;
    assert.equal(hit.lost, true);
    assert.equal(hit.pieces.find((p) => p.ch === '1').death, 'goblin');
  }
  assert.equal(play(level(['1..', '..g']), ['1', 'right']).state.lost, false);
});
test('相鄰的哥布林同歸於盡，也會殺死沒有面向牠的火龍', () => {
  assert.equal(after('1.cg.g', '1', 'right'), '.1cg.g');
  assert.equal(play(level(['1cg.g.']), ['1', 'right']).rows[0], '.1c...');
  assert.equal(play(level(['1cg.>.']), ['1', 'right']).rows[0], '.1cg..');
});
test('火焰每一步只殺死碰到的第一個目標，被水晶、牆壁、樹叢擋住', () => {
  const burn = (row) => play(level([row + '#', '1.' + '.'.repeat(row.length - 1)]), ['1', 'right']).rows[0];
  assert.equal(burn('>.g.v.g'), '>...v.g#');
  const twoSteps = play(level(['>.g.v.g#', '1.......']), ['1', 'right'], ['1', 'right']);
  assert.equal(twoSteps.rows[0], '>.....g#');
  assert.equal(burn('>.c.g'), '>.c.g#');
  assert.equal(burn('>.g.c.g'), '>...c.g#');
  assert.equal(burn('>.g.#.g'), '>...#.g#');
  assert.equal(burn('>.g.T.g'), '>...T.g#');
});
test('火龍四個面向都會噴火，而且只朝面向', () => {
  for (const [rows, dir] of [[['>..', '..1'], 'up'], [['..<', '1..'], 'up'], [['v.', '..', '.1'], 'left'], [['.1', '..', '^.'], 'left']]) {
    const { state } = play(level(rows), ['1', dir]);
    assert.equal(state.lost, true);
    assert.equal(state.pieces.find((p) => p.ch === '1').death, 'fire');
  }
  assert.equal(play(level(['<..', '..1']), ['1', 'up']).state.lost, false);
});
test('怪物可以被推、拉、交換，火龍的面向不變', () => {
  assert.equal(after('1c>.', '1', 'right'), '.1c>');
  assert.equal(after('>2..', '2', 'right').includes('2'), false); // 拉著朝自己的火龍走，會被燒到
  assert.equal(after('<2.', '2', 'right'), '.<2');
  assert.equal(after('3..<.', '3', 'right'), '<..3.');
});
test('鐵柵欄擋住哥布林的攻擊，但擋不住火焰', () => {
  const run = (lv) => play(lv, ['1', 'up']).state.lost;
  assert.equal(run(level(['g.', '.1'])), true);
  assert.equal(run(fence(level(['g.', '.1']), 'v', 0, 0)), false);
  assert.equal(run(level(['>..', '..1'])), true);
  assert.equal(run(fence(level(['>..', '..1']), 'v', 1, 0)), true);
});
test('關著的門擋住火焰，開著的門不會', () => {
  assert.equal(play(level(['>..g', '1...'], ['.R..', '..r.']), ['1', 'right']).rows[0], '>..g');
  assert.equal(play(level(['>..g', '1.c.'], ['.R..', '..r.']), ['1', 'right']).rows[0], '>...');
});
test('怪物會壓住壓力板，死掉後門就關上', () => {
  const lv = level(['>.cg', '1...'], ['...r', '..R.']);
  assert.equal(E.start(lv).open.r, true);
  const burned = play(level(['>.g.', '1...'], ['..r.', '...R']), ['1', 'right']).state;
  assert.equal(burned.open.r, false);
});
test('所有怪物死亡後怪物門才打開', () => {
  const lv = level(['1cg.g.', '......'], ['......', 'M.....']);
  assert.equal(E.start(lv).open.m, false);
  assert.equal(play(lv, ['1', 'down']).rows[0][0], '1');
  const { rows, state } = play(lv, ['1', 'right'], ['1', 'left'], ['1', 'down']);
  assert.equal(state.open.m, true);
  assert.deepEqual(rows, ['..c...', '1.....']);
});
test('最後一隻怪物被門壓死時，怪物門同一步打開', () => {
  const { state } = play(level(['1..', '..g'], ['r.M', '..R']), ['1', 'right']);
  assert.equal(state.pieces.find((p) => p.ch === 'g').death, 'door');
  assert.equal(state.open.m, true);
});
test('沒有移動成功就不會觸發怪物攻擊', () => {
  const lv = level(['1g']);
  assert.equal(E.move(lv, E.start(lv), '1', 'left'), null);
});
test('所有英雄都站上終點才通關', () => {
  const lv = level(['1..2.'], ['.*..*']);
  assert.equal(play(lv, ['1', 'right']).state.won, false);
  assert.equal(play(lv, ['1', 'right'], ['2', 'right']).state.won, true);
});
test('行動不會改到原本的關卡或狀態', () => {
  const lv = level(['1c.']);
  const s = E.start(lv);
  const copy = JSON.stringify([lv, s]);
  E.move(lv, s, '1', 'right');
  assert.equal(JSON.stringify([lv, s]), copy);
});
test('編輯：英雄唯一、牆壁清掉地面、地面清掉牆壁、橡皮擦先清物件', () => {
  let lv = E.createLevel('t', 3, 1);
  lv = E.place(lv, 0, 0, 'objects', '1');
  lv = E.place(lv, 2, 0, 'objects', '1');
  assert.deepEqual(lv.objects, ['..1']);
  lv = E.place(lv, 2, 0, 'floor', '*');
  assert.deepEqual([lv.objects, lv.floor], [['..1'], ['..*']]);
  lv = E.erase(lv, 2, 0);
  assert.deepEqual([lv.objects, lv.floor], [['...'], ['..*']]);
  lv = E.place(lv, 2, 0, 'objects', '#');
  assert.deepEqual([lv.objects, lv.floor], [['..#'], ['...']]);
  lv = E.place(lv, 2, 0, 'floor', 'r');
  assert.deepEqual([lv.objects, lv.floor], [['...'], ['..r']]);
});
test('調整大小會保留內容並遵守限制', () => {
  const lv = level(['1c']);
  assert.deepEqual(E.resize(lv, 'left', 1).objects, ['.1c']);
  assert.deepEqual(E.resize(lv, 'top', 1).objects, ['..', '1c']);
  assert.deepEqual(E.resize(lv, 'right', -1).objects, ['1']);
  assert.equal(E.resize(lv, 'top', -1), lv);
});
test('匯入會拒絕壞掉的資料', () => {
  const ok = level(['1.']);
  assert.deepEqual(E.parseLevel(JSON.stringify(ok)), ok);
  for (const bad of ['x', '{}', null, { ...ok, version: 2 }, { ...ok, objects: ['1'] }, { ...ok, objects: ['1?'] },
    { ...ok, objects: ['11'] }, { ...ok, floor: [], objects: [] }, { ...ok, objects: ['#.'], floor: ['*.'] }]) {
    assert.throws(() => E.parseLevel(bad));
  }
});
test('設計檢查', () => {
  const kinds = (lv) => E.check(lv).map((i) => i.level);
  assert.deepEqual(kinds(level(['...'])), ['error']);
  assert.deepEqual(kinds(level(['1.'], ['R*'])), ['error', 'warning']);
  assert.deepEqual(kinds(level(['1.'])), ['warning']);
  assert.deepEqual(kinds(level(['1.'], ['.*'])), []);
  assert.deepEqual(kinds(level(['1.'], ['M*'])), ['warning']);
  assert.deepEqual(kinds(level(['1g.'], ['..*'])), ['warning']);
  assert.deepEqual(kinds(level(['1..>'], ['.*M.'])), []);
});
test('內建範例沒有警告，而且照解法走可以通關', () => {
  const solutions = {
    '範例：三人同行': '2u 2r 3r 3u 1r 2r 1d 1r 1r 1r 1u 1r 3r 3r 3r',
  };
  const dirs = { u: 'up', d: 'down', l: 'left', r: 'right' };
  for (const s of samples) {
    const lv = E.parseLevel(s);
    assert.deepEqual(E.check(lv), [], s.name);
    const steps = solutions[s.name].split(' ').map(([h, d]) => [h, dirs[d]]);
    assert.equal(play(lv, ...steps).state.won, true, s.name);
  }
});
test('重播通關紀錄', () => {
  const lv = level(['1..'], ['..*']);
  assert.equal(E.encodeMove('1', 'right'), '1r');
  assert.equal(E.replay(lv, '1r1r').won, true);
  assert.equal(E.replay(lv, '1r').won, false);
  for (const bad of ['1u1r1r', '1r1r1l', '2r', '1r1', '4r', null, '1l1r'.repeat(E.MAX_MOVES)]) assert.equal(E.replay(lv, bad), null);
});
