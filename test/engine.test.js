'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const samples = require('../js/samples.js');

const level = (objects, floor) => E.parseLevel({
  game: E.GAME, version: 1, name: 't', objects, floor: floor || objects.map((r) => '.'.repeat(r.length)),
});
/** 依序行動後，把活著的物件以現在的樣子畫回字串。 */
function play(lv, ...steps) {
  let s = E.start(lv);
  for (const [h, d] of steps) s = E.move(lv, s, h, d) || s;
  const rows = lv.objects.map((r) => [...r].map((c) => (c === '#' ? c : '.')));
  for (const p of s.pieces) if (p.alive) rows[p.y][p.x] = p.form;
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
test('祭司不會被怪物殺死，也保護上下左右的隊友，斜角不保護', () => {
  assert.equal(play(level(['4..g']), ['4', 'right'], ['4', 'right']).state.lost, false);
  assert.equal(play(level(['>.4', '...']), ['4', 'down'], ['4', 'up']).state.lost, false);
  const beside = play(level(['1.g', '.4.', '...']), ['1', 'right']).state;
  assert.equal(beside.lost, false);
  assert.deepEqual(beside.attacks[0].saved, [0]);
  assert.equal(play(level(['1.g', '4..']), ['1', 'right']).state.lost, true);
  assert.equal(play(level(['.2.g', '1...', '4...']), ['2', 'right'], ['4', 'up']).state.lost, true);
});
test('祭司擋下火焰，後面的人不會被燒到；離開後保護就消失', () => {
  assert.equal(play(level(['>.4.1', '2....']), ['2', 'right']).state.lost, false);
  assert.equal(play(level(['>.1..', '..4..', '.....']), ['4', 'down']).state.lost, true);
});
test('祭司不保護怪物，也擋不住關上的門', () => {
  assert.equal(play(level(['1.4gg']), ['1', 'right']).rows[0], '.14..');
  assert.equal(play(level(['1.', '4.', '..'], ['r.', 'R.', '..']), ['1', 'right']).state.lost, true);
});
const shieldedOf = (state) => state.pieces.filter((p) => state.shielded.includes(p.id)).map((p) => p.ch).sort().join('');
test('被打到的祭司浮在水上；沒有被打到就會淹死', () => {
  const floating = play(level(['14.g'], ['..~.']), ['1', 'right']);
  assert.deepEqual([floating.rows[0], floating.state.lost, shieldedOf(floating.state)], ['.14g', false, '4']);
  assert.deepEqual(floating.state.filled, [], '水還在');
  assert.equal(play(level(['14..'], ['..~.']), ['1', 'right']).state.lost, true);
});
test('祭司旁的英雄被打到，兩位都有護盾，也都浮在水上', () => {
  // 哥布林只打得到盜賊，祭司是因為盜賊才有護盾
  const { rows, state } = play(level(['.2.g', '.4..', '5...'], ['..~.', '..~.', '....']), ['5', 'right']);
  assert.deepEqual([rows, state.lost, shieldedOf(state)], [['..2g', '..4.', '.5..'], false, '24']);
});
test('祭司旁沒有被打到的英雄沒有護盾，會掉進水裡', () => {
  const { state } = play(level(['.2..', '.4.g', '5...'], ['..~.', '..~.', '....']), ['5', 'right']);
  assert.equal(shieldedOf(state), '4');
  assert.deepEqual(state.pieces.filter((p) => p.death).map((p) => [p.ch, p.death]), [['2', 'water']]);
});
test('一位祭司得到護盾，遠處的分身也有；變成水晶的祭司沒有', () => {
  // 戰士把左邊的祭司推下水，只有右邊的分身被哥布林打到
  const lv = level(['14......g'], ['..~......']);
  const s = E.start(lv);
  const twin = { ...s.pieces.find((p) => p.ch === '4'), id: 99, x: 7 };
  const next = E.move(lv, { ...s, pieces: [...s.pieces, twin] }, '1', 'right');
  assert.deepEqual([next.lost, next.shielded.length], [false, 2]);
  const frozen = E.move(lv, { ...s, pieces: [...s.pieces.map((p) => (p.ch === '4' ? { ...p, form: 'c' } : p)), twin] }, '1', 'right');
  assert.deepEqual([frozen.lost, frozen.shielded, frozen.filled], [true, [99], ['2,0']]);
});
test('走到水上能立刻得到護盾就可以走上去，不必事先有護盾', () => {
  const lv = level(['>.....', '..4...'], ['..~~~.', '......']);
  assert.deepEqual([play(lv, ['4', 'up']).rows[0], play(lv, ['4', 'up']).state.lost], ['>.4...', false]);
  const across = play(lv, ['4', 'up'], ['4', 'right'], ['4', 'right'], ['4', 'right']);
  assert.deepEqual([across.rows[0], across.state.lost], ['>....4', false]);
  const beside = play(level(['1.g', '.4.'], ['.~.', '...']), ['1', 'right']); // 祭司旁的隊友也一樣
  assert.deepEqual([beside.rows[0], beside.state.lost, shieldedOf(beside.state)], ['.1g', false, '14']);
});
test('從地面走到水上得不到護盾就走不進去，就算現在有護盾', () => {
  const lv = level(['>.4...', '......'], ['......', '..~...']);
  const { state } = play(lv, ['4', 'left'], ['4', 'right']);
  assert.equal(state.shielded.length, 1);
  assert.equal(E.move(lv, state, '4', 'down'), null);
  const alone = level(['1.g', '...', '.4.'], ['.~.', '...', '...']); // 沒有祭司保護，走進去只會被殺死
  assert.equal(E.move(alone, E.start(alone), '1', 'right'), null);
});
test('已經浮在水上的英雄可以自由移動，走到得不到護盾的水上就淹死', () => {
  const lv = level(['>.4...', '......'], ['...~~.', '...~..']);
  const afloat = play(lv, ['4', 'right']).state;
  assert.equal(afloat.lost, false);
  const off = E.move(lv, afloat, '4', 'down');
  assert.deepEqual([off.lost, off.pieces.find((p) => p.ch === '4').death], [true, 'water']);
});
test('戰士推著祭司走到水上，兩位都有護盾', () => {
  const lv = level(['...g...', '.14....'], ['.......', '...~~~.']);
  const { rows, state } = play(lv, ['1', 'right'], ['1', 'right']);
  assert.deepEqual([rows[1], state.lost, shieldedOf(state)], ['...14..', false, '14']);
  assert.equal(E.move(lv, state, '1', 'right').lost, true, '再往前就離開哥布林，淹死');
});
test('詩人走到水上能得到護盾時，會帶著大家一起走', () => {
  const lv = level(['5..g', '4...'], ['.~..', '....']);
  assert.equal(E.move(lv, E.start(lv), '5', 'right'), null, '哥布林也被帶走，打不到詩人');
  const { rows, state } = play(level(['.4...', '.5.g.'], ['.....', '..~..']), ['5', 'down'], ['5', 'right']);
  assert.equal(state.lost, false, rows.join('/'));
  const near = play(level(['4...', '5.g#'], ['....', '.~..']), ['5', 'right']); // 哥布林被牆擋住
  assert.deepEqual([near.rows, near.state.lost], [['.4..', '.5g#'], false]);
});
test('分身各自判斷能不能走上水面', () => {
  const lv = level(['>.....', '..4...', '......'], ['..~...', '....~.', '......']);
  const s = E.start(lv);
  const twin = { ...s.pieces.find((p) => p.ch === '4'), id: 99, x: 4, y: 2 };
  const both = E.move(lv, { ...s, pieces: [...s.pieces, twin] }, '4', 'up');
  assert.deepEqual([both.lost, both.pieces.map((p) => [p.x, p.y])], [false, [[0, 0], [2, 0], [4, 1]]], '一位得到護盾，全體都有');
  const dry = level(['......', '..4...', '......'], ['......', '....~.', '......']);
  const d = E.start(dry);
  const one = E.move(dry, { ...d, pieces: [...d.pieces, { ...d.pieces[0], id: 99, x: 4, y: 2 }] }, '4', 'up');
  assert.deepEqual([one.lost, one.pieces.map((p) => [p.x, p.y])], [false, [[2, 0], [4, 2]]]);
});
test('浮在水上時怪物不再攻擊，下一步沒有護盾就淹死', () => {
  const lv = level(['14..', '....', '..^.', '....', '..6.'], ['..~.', '....', '....', '....', '....']);
  assert.equal(play(lv, ['1', 'right']).state.lost, false);
  assert.equal(play(lv, ['1', 'right'], ['6', 'up'], ['6', 'up']).state.pieces.find((p) => p.ch === '4').death, 'water');
});
test('有護盾時浮在沉著的鏡子上面，鏡子不會碎', () => {
  const lv = level(['14e..', '....g', '.....'], ['...~.', '.....', '.....']);
  const s = E.start(lv);
  const sunk = { ...s, pieces: s.pieces.map((p) => (p.ch === 'e' ? { ...p, x: 3, alive: false, sunk: true } : p.ch === 'g' ? { ...p, y: 0 } : p.ch === '4' ? { ...p, x: 2 } : { ...p, x: 1 })) };
  const next = E.move(lv, sunk, '1', 'right');
  assert.deepEqual([next.lost, next.pieces.some((p) => p.sunk)], [false, true]);
});
test('詩人移動時，5x5 內的東西跟著走，範圍外的不動', () => {
  const { rows } = play(level(['c......', '..c....', '...5...', '....g..', '......c', '...c...', '.......'].map((r) => r + '.')), ['5', 'right']);
  assert.deepEqual(rows, ['c.......', '...c....', '....5...', '.....g..', '......c.', '...c....', '........']);
  assert.equal(after('1c5.2..3', '5', 'right'), '.1c5.2.3');
});
test('詩人的能量場：被擋住的留在原地，後面的也跟著停', () => {
  assert.deepEqual(play(level(['.cc#', '.5..']), ['5', 'right']).rows, ['.cc#', '..5.']);
  assert.deepEqual(play(level(['.cT.', '.5..']), ['5', 'right']).rows, ['.cT.', '..5.']);
  assert.deepEqual(play(fence(level(['.c..', '.5..']), 'v', 1, 0), ['5', 'right']).rows, ['.c..', '..5.']);
  assert.deepEqual(play(level(['5..cc.']), ['5', 'right']).rows, ['.5.cc.']);
});
test('詩人自己走不動時，全部都不動', () => {
  assert.deepEqual(play(level(['.c..', '.5#.']), ['5', 'right']).rows, ['.c..', '.5#.']);
  assert.equal(after('5cc#', '5', 'right'), '5cc#');
  assert.equal(after('5cc.', '5', 'right'), '.5cc');
  assert.equal(after('5ccc.', '5', 'right'), '5ccc.');
});
test('德魯伊把英雄、怪物、樹叢變成水晶，再撞一次恢復', () => {
  for (const ch of ['1', '>', 'T']) {
    const once = play(level([`6${ch}..`]), ['6', 'right']);
    assert.equal(once.rows[0], '6c..');
    assert.equal(once.state.pieces[1].ch, ch);
    assert.equal(play(level([`6${ch}..`]), ['6', 'right'], ['6', 'right']).rows[0], `6${ch}..`);
  }
  assert.equal(play(level(['6g']), ['6', 'right']).state.lost, false);
  assert.equal(play(level(['6g']), ['6', 'right'], ['6', 'right']).state.lost, true); // 恢復後馬上攻擊
});
test('德魯伊不能把鏡子變成水晶，也推不動鏡子', () => {
  for (const mirror of Object.keys(E.MIRRORS)) {
    const lv = level([`6${mirror}.`]);
    assert.equal(E.move(lv, E.start(lv), '6', 'right'), null, mirror);
  }
});
test('德魯伊撞普通水晶會變成樹叢；隔著鐵柵欄撞不到，也不能推', () => {
  assert.equal(after('6c.', '6', 'right'), '6T.');
  assert.equal(play(level(['6c.']), ['6', 'right'], ['6', 'right']).rows[0], '6c.');
  const lv = fence(level(['61.']), 'v', 0, 0);
  assert.equal(E.move(lv, E.start(lv), '6', 'right'), null);
  assert.equal(after('6#', '6', 'right'), '6#');
  assert.equal(after('6..', '6', 'right'), '.6.');
});
test('變成水晶的英雄可以被移動，但不能行動，也不算站上終點', () => {
  const lv = level(['162..', '.....']);
  const { rows, state } = play(lv, ['6', 'right'], ['6', 'down'], ['1', 'right'], ['1', 'right']);
  assert.deepEqual(rows, ['..1c.', '.6...']);
  assert.equal(E.move(lv, state, '2', 'right'), null);
  const goals = level(['16', '..'], ['*.', '.*']);
  assert.equal(play(goals, ['6', 'down']).state.won, true);
  assert.equal(play(goals, ['6', 'left'], ['6', 'down']).state.won, false);
});
test('水晶化的怪物不攻擊、擋得住火焰，也不算活著', () => {
  const { rows, state } = play(level(['>.g1', '..6.', '....']), ['6', 'up'], ['6', 'down']);
  assert.deepEqual(rows, ['>.c1', '....', '..6.']);
  assert.equal(state.lost, false);
  assert.equal(state.open.m, false); // 火龍還活著
  assert.equal(play(level(['6g']), ['6', 'right']).state.open.m, true);
});
test('水晶化的英雄被門壓碎就算失敗', () => {
  assert.equal(play(level(['621', '...'], ['.Rr', '...']), ['6', 'right'], ['1', 'down']).state.lost, true);
});
test('怪物在怪物門裡恢復原狀，會被關上的門壓死，門再打開', () => {
  const lv = level(['1.g..', '..6.4'], ['...M.', '.....']);
  const { state } = play(lv, ['6', 'up'], ['1', 'right'], ['1', 'right'], ['1', 'left'], ['6', 'right'], ['6', 'up']);
  assert.equal(state.pieces.find((p) => p.ch === 'g').death, 'door');
  assert.equal(state.open.m, true);
  assert.equal(state.lost, false);
});
test('樹叢變成的水晶可以推走，也能壓住壓力板', () => {
  const { rows, state } = play(level(['1T..', '6...'], ['..r.', '....']), ['6', 'right'], ['6', 'up'], ['1', 'right']);
  assert.deepEqual(rows, ['.1c.', '.6..']);
  assert.equal(state.open.r, true);
});
test('任何英雄都不能自己走進水裡', () => {
  for (const h of '123456') {
    const lv = level([`${h}.`], ['.~']);
    assert.equal(E.move(lv, E.start(lv), h, 'right'), null, h);
  }
});
test('水晶被推下水會把水填成地面，之後可以走過去', () => {
  const lv = level(['1c...'], ['..~..']);
  const { rows, state } = play(lv, ['1', 'right']);
  assert.equal(rows[0], '.1...');
  assert.deepEqual(state.filled, ['2,0']);
  assert.equal(state.lost, false);
  assert.equal(play(lv, ['1', 'right'], ['1', 'right'], ['1', 'right']).rows[0], '...1.');
  assert.deepEqual(E.start(lv).filled, []);
});
test('一次只填一格：兩格寬的水要兩個水晶', () => {
  const lv = level(['1cc....'], ['...~~..']);
  assert.equal(play(lv, ['1', 'right']).rows[0], '.1c....');
  assert.equal(play(lv, ['1', 'right'], ['1', 'right']).rows[0], '..1c...');
  assert.deepEqual(play(lv, ['1', 'right'], ['1', 'right'], ['1', 'right']).state.filled, ['3,0', '4,0']);
});
test('怪物被推下水會死，水還在，怪物門打開', () => {
  const { rows, state } = play(level(['1c>..'], ['...~M']), ['1', 'right']);
  assert.equal(rows[0], '.1c..');
  assert.equal(state.pieces.find((p) => p.ch === '>').death, 'water');
  assert.deepEqual(state.filled, []);
  assert.equal(state.open.m, true);
});
test('落水的哥布林會先和相鄰的怪物同歸於盡', () => {
  const { state } = play(level(['1cg.g'], ['...~.']), ['1', 'right']);
  assert.equal(state.pieces.filter((p) => p.ch === 'g' && p.alive).length, 0);
});
test('英雄被推下水或被詩人帶下水會淹死，算失敗', () => {
  for (const s of [play(level(['12.'], ['..~']), ['1', 'right']), play(level(['5..', '1..'], ['...', '.~.']), ['5', 'right'])]) {
    assert.equal(s.state.lost, true);
    assert.equal(s.state.pieces.find((p) => p.death).death, 'water');
  }
});
test('詩人把水晶帶下水也會填平；詩人前面是水就全部不動', () => {
  assert.deepEqual(play(level(['5..', 'c..'], ['...', '.~.']), ['5', 'right']).state.filled, ['1,1']);
  assert.deepEqual(play(level(['5..', 'c..'], ['.~.', '...']), ['5', 'right']).rows, ['5..', 'c..']);
});
test('水晶化的怪物和樹叢可以填水；水晶化的英雄沉下去算失敗', () => {
  for (const [ch, lost] of [['g', false], ['T', false], ['2', true]]) {
    const { state } = play(level([`1${ch}.`, '.6.'], ['..~', '...']), ['6', 'up'], ['1', 'right']);
    assert.deepEqual(state.filled, ['2,0'], ch);
    assert.equal(state.lost, lost, ch);
  }
});
test('法師可以隔著水交換，火焰可以越過水面', () => {
  assert.equal(after('3..c', '3', 'right', '.~~.'), 'c..3');
  assert.equal(play(level(['>..g', '1...'], ['.~~.', '....']), ['1', 'down']).state.pieces[1].alive, true);
  assert.equal(play(level(['>..g', '1...'], ['.~~.', '....']), ['1', 'right']).state.pieces[1].death, 'fire');
});
test('水面上不能放東西，互相取代', () => {
  assert.throws(() => level(['c'], ['~']));
  const water = E.place(level(['c.']), 0, 0, 'floor', '~');
  assert.deepEqual([water.objects, water.floor], [['..'], ['~.']]);
  const back = E.place(water, 0, 0, 'objects', 'g');
  assert.deepEqual([back.objects, back.floor], [['g.'], ['..']]);
});
test('通關紀錄支援新角色', () => {
  assert.equal(E.replay(level(['4.5.6.'], ['*.*..*']), '6r').won, true);
  assert.equal(E.replay(level(['1.'], ['.*']), '7r'), null);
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

// ---------- 鏡子 ----------

/** 按一次「互動」後的地圖；被擋住時 state 是 null。 */
function reflect(lv, times = 1) {
  let s = E.start(lv);
  for (let i = 0; i < times && s; i++) s = E.interact(lv, s);
  if (!s) return { rows: null, state: null };
  const rows = lv.objects.map((r) => [...r].map((c) => (c === '#' ? c : '.')));
  for (const p of s.pieces) if (p.alive) rows[p.y][p.x] = p.form;
  return { rows: rows.map((r) => r.join('')), state: s };
}
const mirrored = (rows, times) => reflect(level(rows), times).rows;

test('四個朝向的鏡子都把東西送到另一個方向的相同距離，反過來也一樣', () => {
  const cases = [
    [['...', '...', 'e.c'], ['c..', '...', 'e..']],
    [['...', '...', 'c.q'], ['..c', '...', '..q']],
    [['x.c', '...', '...'], ['x..', '...', 'c..']],
    [['c.z', '...', '...'], ['..z', '...', '..c']],
  ];
  for (const [a, b] of cases) {
    assert.deepEqual(mirrored(a), b);
    assert.deepEqual(mirrored(b), a);
  }
});
test('鏡子背面不反射，也不反射第一個東西後面的東西', () => {
  assert.equal(mirrored(['...', 'cxc', '.#.']), null);
  assert.equal(mirrored(['c', 'e']), null); // 另一邊是地圖外
  assert.equal(mirrored(['cq', '..']), null);
  assert.equal(mirrored(['c..', '...', '..z']), null);
  assert.deepEqual(mirrored(['...', '...', '...', 'ec1']), ['...', '...', 'c..', 'e.1']);
});
test('牆壁、樹叢和關著的門擋住視線與落點，鐵柵欄不會', () => {
  for (const [objects, floor] of [[['...', '...', 'e#c']], [['...', '...', 'eTc']], [['...', '...', 'e.c'], ['...', '...', '.R.']]]) {
    assert.deepEqual(E.reflections(level(objects, floor), E.start(level(objects, floor))), []);
  }
  for (const [objects, floor] of [[['#..', '...', 'e.c']], [['...', '#..', 'e.c']], [['...', '...', 'e.c'], ['R..', '...', '...']]]) {
    const lv = level(objects, floor);
    assert.deepEqual(E.reflections(lv, E.start(lv)).map((i) => i.blocked), [true]);
    assert.equal(E.interact(lv, E.start(lv)), null);
  }
  let fenced = level(['...', '...', 'e.c']);
  fenced = E.setFence(E.setFence(fenced, { kind: 'v', x: 0, y: 2 }, true), { kind: 'h', x: 0, y: 1 }, true);
  assert.deepEqual(reflect(fenced).rows, ['c..', '...', 'e..']);
});
test('每面鏡子只反射離它最近的東西，較遠的不動，也不會讓互動無效', () => {
  assert.deepEqual(mirrored(['1....', '.....', '.....', '.....', '.....', 'e.c..']), ['1....', '.....', '.....', 'c....', '.....', 'e....']);
  assert.deepEqual(mirrored(['...', '1..', 'e.c']), ['...', '...', 'e1c']);
  assert.deepEqual(mirrored(['#....', '1....', 'e..c.']), ['#....', '.....', 'e1.c.']); // 水晶若要反射會被牆擋住
});
test('落點上有別的東西就無法反射，等距的兩個東西彼此擋住', () => {
  for (const rows of [['1..', '...', 'e.c'], ['c..', '...', 'e.c']]) { // 一樣的東西也不互換或合併
    const lv = level(rows);
    assert.deepEqual(E.reflections(lv, E.start(lv)).map((i) => i.blocked), [true, true]);
    assert.equal(E.interact(lv, E.start(lv)), null);
  }
});
test('轉彎之後的路徑上有別的東西，也算被擋住', () => {
  const rows = ['....1', '.....', '.....', '.....', '.....', '.....', 'e...q'];
  assert.deepEqual(mirrored(rows)[4], '1....');
  assert.equal(mirrored(rows.map((r, y) => (y === 5 ? 'c....' : r))), null);
  const landing = level(rows.map((r, y) => (y === 4 ? 'c....' : r))); // 落點上的水晶這次也會被左邊的鏡子反射走，一樣算擋住
  assert.deepEqual(E.reflections(landing, E.start(landing)).map((i) => i.blocked).sort(), [false, true]);
  assert.equal(E.interact(landing, E.start(landing)), null);
});
test('只要有一個被擋住，全部都不動', () => {
  const lv = level(['...#...', '.......', 'e.c.#..']);
  assert.ok(E.interact(lv, E.start(lv)));
  const bad = level(['...#..', '......', 'e.ce.c']);
  assert.deepEqual(E.reflections(bad, E.start(bad)).map((i) => i.blocked), [false, true]);
  assert.equal(E.interact(bad, E.start(bad)), null);
});
test('兩面鏡子之間：反射、複製、再合併', () => {
  const lv = level(['.....', '....1', '.....', 'e...q']);
  assert.deepEqual(reflect(lv, 1).rows, ['.....', '.....', '.....', 'e.1.q']);
  const two = reflect(lv, 2);
  assert.deepEqual(two.rows, ['.....', '1...1', '.....', 'e...q']);
  assert.equal(new Set(two.state.pieces.map((p) => p.id)).size, 4);
  assert.deepEqual(reflect(lv, 3).rows, ['.....', '.....', '.....', 'e.1.q']);
  assert.equal(reflect(lv, 3).state.pieces.length, 3);
});
test('反射路徑經過第二面鏡子會轉彎，各段相加等於第一段的長度', () => {
  const rows = ['....c', '.....', '.....', '.....', '.....', '.....', 'e...q'];
  assert.deepEqual(mirrored(rows), ['.....', '.....', '.....', '.....', 'c....', '.....', 'e...q']); // 6 = 左 4 + 上 2
  const [image] = E.reflections(level(rows), E.start(level(rows)));
  assert.deepEqual(image.path, [[4, 0], [4, 6], [0, 6], [0, 4]]);
  assert.equal(mirrored(['....c', '.....', '.....', '.....', 'e...q']), null); // 剛好落在鏡子上
  assert.equal(mirrored(['....c', '.....', '.....', '.....', '.....', '.....', 'x...q']), null); // 往下是地圖外
  assert.equal(mirrored(['....c', '.....', '.....', '.....', '.....', '.....', 'q...q']), null); // 碰到背面
});
test('不同的東西不能落在同一格，水晶化的英雄要同一位才能合併', () => {
  assert.equal(mirrored(['c...1', '.....', 'e...q']), null);
  assert.equal(mirrored(['1...2', '.....', 'e...q']), null);
  assert.deepEqual(mirrored(['g...g', '.....', 'e...q']), ['.....', '.....', 'e.g.q']);
  const lv = level(['c...2', '.....', 'e...q']);
  const s = E.start(lv);
  s.pieces.find((p) => p.ch === '2').form = 'c';
  assert.equal(E.interact(lv, s), null);
});
test('鏡子可以推、拉、交換、帶著走', () => {
  assert.equal(after('1q.', '1', 'right'), '.1q');
  assert.equal(after('q2.', '2', 'right'), '.q2');
  assert.equal(after('5q.', '5', 'right'), '.5q');
});
test('鏡子落水後沉在水裡，水還在，也不再有任何作用', () => {
  const sunk = (s) => s.pieces.filter((p) => p.sunk).map((p) => `${p.ch}${p.x},${p.y}`);
  const lv = level(['1e.c', '....', '....'], ['..~.', '....', '....']);
  const { rows, state } = play(lv, ['1', 'right']);
  assert.deepEqual([rows[0], state.filled, sunk(state), state.lost], ['.1.c', [], ['e2,0'], false]);
  assert.equal(E.isWater(lv, state.filled, 2, 0), true);
  assert.deepEqual(E.reflections(lv, state), []);
  // 法師的魔法直接越過去
  const over = play(level(['1e.c', '.3..'], ['..~.', '....']), ['1', 'right'], ['1', 'left'], ['3', 'up'], ['3', 'right']);
  assert.equal(over.rows[0], '1c.3');
});
test('英雄可以自己走上沉著的鏡子，鏡子碎掉、英雄淹死；一般的水仍然走不進去', () => {
  for (const hero of '123456') {
    const lv = level([`${hero}...`], ['.~~.']);
    const s = E.start(lv);
    assert.equal(E.move(lv, s, hero, 'right'), null, hero);
    s.pieces.push({ id: 9, ch: 'e', form: 'e', x: 1, y: 0, alive: false, death: 'water', sunk: true });
    const next = E.move(lv, s, hero, 'right');
    assert.equal(next.lost, true, hero);
    assert.equal(next.pieces[0].death, 'water', hero);
    assert.equal(next.pieces[1].sunk, false, hero);
    assert.deepEqual(next.filled, [], hero);
  }
});
test('有東西落在沉著的鏡子上：鏡子碎掉，落下的東西照落水處理', () => {
  const push = (ch) => play(level([`1${ch}e.`], ['...~']), ['1', 'right'], ['1', 'right']).state;
  const left = (s) => s.pieces.filter((p) => p.sunk).map((p) => p.ch).join('');
  const crystal = push('c');
  assert.deepEqual([left(crystal), crystal.filled], ['', ['3,0']]);
  const dragon = push('v');
  assert.deepEqual([left(dragon), dragon.filled, dragon.pieces.find((p) => p.ch === 'v').death], ['', [], 'water']);
  const hero = push('2');
  assert.deepEqual([left(hero), hero.lost], ['', true]);
  assert.deepEqual([left(push('q')), push('q').filled], ['q', []]); // 換成後來的鏡子沉著
});
test('每個終點都要站著英雄才算通關', () => {
  assert.equal(play(level(['1..'], ['.**']), ['1', 'right']).state.won, false);
  assert.equal(play(level(['12..'], ['.**.']), ['2', 'right']).state.won, true);
  assert.equal(play(level(['12...'], ['.**.*']), ['2', 'right']).state.won, false);
  assert.equal(play(level(['1c.'], ['.**']), ['1', 'right']).state.won, false); // 水晶站著不算
  assert.match(E.check(level(['1..'], ['.**']))[0].text, /無法站滿/);
  assert.deepEqual(E.check(level(['1.e'], ['**.'])), []); // 有鏡子就可能複製
});
test('法師的魔法在鏡面轉彎；碰到背面就和鏡子交換', () => {
  assert.deepEqual(play(level(['c..', '...', 'e.3']), ['3', 'left']).rows, ['3..', '...', 'e.c']);
  assert.deepEqual(play(level(['...', '3.e']), ['3', 'right']).rows, ['...', 'e.3']);
  assert.deepEqual(play(level(['...', 'e.3']), ['3', 'left']).rows, ['...', 'e3.']); // 沒有目標就走一步
  assert.equal(E.move(level(['..', 'e3']), E.start(level(['..', 'e3'])), '3', 'left'), null); // 鏡子擋在前面
  assert.deepEqual(play(level(['3...c', '.....', 'e...q', '.....']), ['3', 'down']).rows,
    ['c...3', '.....', 'e...q', '.....']);
  const loop = level(['x3z', '...', 'e.q']);
  assert.equal(E.move(loop, E.start(loop), '3', 'left'), null); // 繞一圈回到自己
});
test('火焰在鏡面轉彎，背面會擋住，繞一圈會燒到自己', () => {
  const dead = (rows) => play(level(rows), ['1', 'right']).state.pieces.filter((p) => !p.alive).map((p) => p.ch).join('');
  assert.equal(dead(['g...', '....', 'e..<', '1...']), 'g');
  assert.equal(dead(['....', 'gq.<', '....', '1...']), '');
  assert.equal(dead(['x<z', '...', 'e.q', '1..']), '<');
});
test('火龍反射後，面向以鏡子的朝向為軸翻轉', () => {
  const facing = { x: '<^ v> >v ^<', e: '<v ^> >^ v<', q: '>v ^< <^ v>', z: '>^ v< <v ^>' };
  const rows = { // 火龍在鏡子的左右兩側，反射到上下方
    x: [(d) => [`x.${d}`, '...', '...'], (d) => ['x..', '...', `${d}..`]],
    e: [(d) => ['...', '...', `e.${d}`], (d) => [`${d}..`, '...', 'e..']],
    q: [(d) => ['...', '...', `${d}.q`], (d) => [`..${d}`, '...', '..q']],
    z: [(d) => [`${d}.z`, '...', '...'], (d) => ['..z', '...', `..${d}`]],
  };
  for (const [mirror, pairs] of Object.entries(facing)) { // 每一組的第一個都是正對鏡子
    const [side, end] = rows[mirror];
    for (const [from, to] of pairs.split(' ')) {
      assert.deepEqual(mirrored(side(from)), end(to), `${mirror} ${from}`);
      assert.deepEqual(mirrored(end(to)), side(from), `${mirror} ${to}`); // 再按一次就還原
    }
  }
  const twice = ['....v', '.....', '.....', '.....', '.....', '.....', 'e...q'];
  assert.equal(mirrored(twice)[4], '^....'); // 經過兩面鏡子：下 → 右 → 上
});
test('互動算一步：反射後怪物攻擊、落水、更新門', () => {
  assert.equal(reflect(level(['.g.', '...', 'e.1'])).state.lost, true);
  const drown = reflect(level(['...', '...', 'e.1'], ['~..', '...', '...'])).state;
  assert.equal(drown.pieces.find((p) => p.ch === '1').death, 'water');
  assert.deepEqual(reflect(level(['...', '...', 'e.c'], ['~..', '...', '...'])).state.filled, ['0,0']);
  assert.equal(reflect(level(['...', '...', 'e.c'], ['r.R', '...', '...'])).state.open.r, true);
});
test('分身一起移動，不會互相推或拉；全部站上終點才通關，死一個就失敗', () => {
  const clone = (lv, hero, dir) => { const s = reflect(lv, 1).state; return E.move(lv, s, hero, dir) || s; };
  const where = (s) => s.pieces.filter((p) => p.alive && !E.isMirror(p.form)).map((p) => `${p.form}${p.x}${p.y}`).sort().join(' ');
  const split = (hero, extra = {}, floor = {}) => {
    const rows = ['.....', '.....', '.....', '.....', `e.${hero}.q`];
    const ground = rows.map((_, y) => floor[y] || '.....');
    return level(rows.map((r, y) => extra[y] || r), ground);
  };
  assert.equal(where(clone(split('1'), '1', 'up')), '101 141');
  assert.equal(where(clone(split('1', { 2: '.c...' }), '1', 'right')), '112 142 c22');
  assert.equal(where(clone(split('1', { 1: '#....' }), '1', 'up')), '102 141');
  assert.equal(reflect(split('1', {}, { 2: '*...*' })).state.won, true);
  assert.equal(reflect(split('1', {}, { 2: '*....' })).state.won, false);
  assert.equal(reflect(split('1', { 2: '.g...' })).state.lost, true);
  // 排成一直線的分身
  const line = (row, hero) => {
    const lv = level([row.replaceAll(hero, 'c')]);
    const s = E.start(lv);
    s.pieces.forEach((p, i) => { if (row[p.x] === hero) s.pieces[i] = { ...p, ch: hero, form: hero }; });
    const next = E.move(lv, s, hero, 'right') || s;
    const out = [...'.'.repeat(row.length)];
    next.pieces.forEach((p) => { out[p.x] = p.form; });
    return out.join('');
  };
  assert.equal(line('11c.', '1'), '.11c');
  assert.equal(line('1c1.', '1'), '.1c1');
  assert.equal(line('.11', '1'), '.11');
  assert.equal(line('c22.', '2'), '.c22');
  assert.equal(line('2c2.', '2'), '.2c2');
  assert.equal(line('66.', '6'), '.66');
  assert.equal(line('.66', '6'), '.6c');
  assert.equal(line('5.c5..', '5'), '.5.c5.'); // 能量場重疊，水晶也只走一格
  assert.equal(line('.5.5', '5'), '..55');
});
test('鏡子的通關紀錄可以重播', () => {
  const lv = level(['...', '...', 'e.1'], ['*..', '...', '...']);
  assert.equal(E.replay(lv, E.INTERACT).won, true);
  assert.equal(E.replay(lv, '1l1r0i').won, true);
  assert.equal(E.replay(lv, '0u'), null);
  assert.equal(E.replay(level(['1.']), '0i'), null);
});
