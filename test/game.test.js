'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const G = require('../js/game.js');

const start = (objects, floor) => G.create(E.parseLevel({ game: E.GAME, version: 1, name: 't', objects, floor }));

test('走步、復原與重新開始', () => {
  const game = start(['1c..'], ['..~*']);
  const opening = G.describe(game);
  assert.deepEqual(opening.objects, ['1c..']);
  assert.match(G.act(game, 'undo'), /開局/);
  assert.match(G.act(game, '1u'), /走不動/);
  for (const bad of ['1x', '', '1r1r', null, undefined, 5, ['1r'], '__proto__']) assert.match(G.act(game, bad), /看不懂/);
  assert.deepEqual(G.describe(game), opening, '失敗的操作不會改變盤面');

  assert.equal(G.act(game, '1r'), null);
  assert.deepEqual(G.describe(game).objects, ['.1..']);
  assert.deepEqual(G.describe(game).floor, ['...*'], '填成地面的水不再顯示成水');
  assert.equal(G.act(game, 'undo'), null);
  assert.deepEqual(G.describe(game), opening);
  for (const move of ['1r', '1r', 'restart']) assert.equal(G.act(game, move), null);
  assert.deepEqual(G.describe(game), opening);

  for (const move of ['1r', '1r', '1r']) assert.equal(G.act(game, move), null);
  const end = G.describe(game);
  assert.equal(end.status, 'won');
  assert.equal(E.checkProof(game.level, end.moves), null, '通關的步驟可以當作證明');
  assert.match(G.act(game, 'undo'), /已經通關/);
});

test('英雄死亡後只能復原或重新開始，並說明死因', () => {
  const game = start(['1.g'], ['..*']);
  assert.equal(G.act(game, '1r'), null);
  assert.equal(G.describe(game).status, 'lost');
  assert.deepEqual(G.describe(game).deaths, ['戰士被哥布林擊殺']);
  assert.deepEqual(G.describe(game).objects, ['..g']);
  assert.match(G.act(game, '1l'), /undo/);
  assert.equal(G.act(game, 'undo'), null);
  assert.equal(G.describe(game).status, 'playing');
});

test('說明變成水晶的東西原本是什麼，以及哪些門開著', () => {
  const game = start(['6g..', '1...'], ['...M', '..**']);
  assert.deepEqual(G.describe(game).openDoors, []);
  assert.equal(G.act(game, '6r'), null);
  const view = G.describe(game);
  assert.deepEqual(view.objects, ['6c..', '1...']);
  assert.deepEqual(view.crystals, [{ x: 1, y: 0, was: 'g' }]);
  assert.deepEqual(view.openDoors, ['M']);
});

test('盤面會列出沉在水裡的鏡子，那一格仍然是水', () => {
  const lv = E.parseLevel({ game: E.GAME, version: 1, name: 't', objects: ['1ce.'], floor: ['...~'] });
  const game = G.create(lv);
  assert.equal(G.act(game, '1r'), null);
  let view = G.describe(game);
  assert.deepEqual([view.floor, view.objects, view.sunkenMirrors], [['...~'], ['.1c.'], [{ x: 3, y: 0, was: 'e' }]]);
  assert.equal(G.act(game, '1r'), null);
  view = G.describe(game);
  assert.deepEqual([view.floor, view.sunkenMirrors], [['....'], []]);
});

test('盤面會列出有護盾的英雄', () => {
  const game = start(['14.g'], ['..~.']);
  assert.deepEqual(G.describe(game).shielded, []);
  assert.equal(G.act(game, '1r'), null);
  const view = G.describe(game);
  assert.deepEqual([view.status, view.floor, view.shielded], ['playing', ['..~.'], [{ x: 2, y: 0, hero: '4' }]]);
});
