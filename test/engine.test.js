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
test('同色壓力板要全部壓住，門才會開', () => {
  assert.equal(E.start(level(['1c.'], ['rrR'])).open.r, true);
  assert.equal(E.start(level(['1..'], ['rrR'])).open.r, false);
  assert.equal(E.start(level(['1..'], ['..R'])).open.r, false);
});
test('門關上時水晶會碎掉', () => {
  const { rows, state } = play(level(['1..', '.c.'], ['r..', '.R.']), ['1', 'right']);
  assert.deepEqual(rows, ['.1.', '...']);
  assert.equal(state.crushed, false);
});
test('門關上時壓住英雄即失敗，之後不能再行動', () => {
  const lv = level(['1..', '.2.'], ['r..', '.R.']);
  const { state } = play(lv, ['1', 'right']);
  assert.equal(state.crushed, true);
  assert.equal(E.move(lv, state, '1', 'right'), null);
});
test('盜賊離開壓力板時把水晶拉上去，門維持打開', () => {
  const { rows, state } = play(level(['c2..'], ['.rR.']), ['2', 'right']);
  assert.equal(rows[0], '.c2.');
  assert.equal(state.open.r, true);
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
});
test('內建範例沒有警告，而且照解法走可以通關', () => {
  const solutions = {
    '範例：三人同行': '2u 2r 3r 3u 1r 2r 1d 1r 1r 1r 1u 1r 3r 3r 3r',
  };
  const dirs = { u: 'up', d: 'down', l: 'left', r: 'right' };
  for (const s of samples) {
    assert.deepEqual(E.check(E.parseLevel(s)), [], s.name);
    const steps = solutions[s.name].split(' ').map(([h, d]) => [h, dirs[d]]);
    assert.equal(play(s, ...steps).state.won, true, s.name);
  }
});
