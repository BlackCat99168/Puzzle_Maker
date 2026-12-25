'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const E = require('../js/engine.js');
const { solve } = require('../js/solver.js');

const level = (objects, floor) => E.parseLevel({ game: E.GAME, version: 1, name: 't', objects, floor });
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replaceAll('\r\n', '\n'); // Windows 取出的檔案可能是 CRLF
const guide = read('ai.txt');

test('找出最短解，分得出無解和搜尋不完', () => {
  const water = level(['1c..'], ['..~*']);
  assert.equal(solve(water).moves, '1r1r1r');
  const mirror = level(['...', '...', 'e.1'], ['*..', '...', '...']);
  assert.equal(solve(mirror).moves, E.INTERACT);
  assert.deepEqual(solve(level(['1#.'], ['..*'])), { moves: null, explored: 1, complete: true });
  assert.equal(solve(level(['1.....'], ['.....*']), 3).complete, false);
  const two = level(['12..', '....'], ['..**', '....']);
  assert.equal(E.checkProof(two, solve(two).moves), null);
});

test('同一個盤面有沒有護盾，在有水的關卡算不同的狀態', () => {
  const lv = level(['>.4...', '......'], ['...~~*', '...~~.']); // 要先走進火線拿到護盾，才能過水
  const { moves } = solve(lv);
  assert.equal(moves.length / 2, 5);
  assert.equal(E.checkProof(lv, moves), null);
});

test('證明過不了時，說明卡在哪一步', () => {
  const lv = level(['1...', 'T...'], ['..*.', '....']);
  assert.equal(E.checkProof(lv, '1r1r'), null);
  assert.match(E.checkProof(lv, '1r'), /還沒有通關/);
  assert.match(E.checkProof(lv, '1d1r1r'), /第 1 步（1d）走不動/);
  assert.match(E.checkProof(lv, '1r1r1r'), /第 3 步（1r）之前就已經通關/);
  assert.match(E.checkProof(level(['1.g'], ['..*']), '1r'), /第 1 步（1r）之後有英雄死亡/);
  for (const bad of ['1x', '1', null, undefined, '1r'.repeat(2001)]) assert.match(E.checkProof(lv, bad), /格式不對/);
});

test('AI 出題說明裡的範例能通關，符號也都有列出來', () => {
  const example = JSON.parse(/^\{\n[\s\S]*?\n\}$/m.exec(guide)[0]);
  assert.equal(E.checkProof(E.parseLevel(example.level), example.moves), null);
  const chars = guide.split('二、地圖格式')[1].split('三、步驟格式')[0];
  for (const ch of '#Tc123456g^v<>qezx*~rybpRYBPM') assert.ok(chars.includes(ch), ch);
});

test('命令列：輸入地圖，輸出可以上傳的 JSON', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'solver-')), 'level.json');
  const run = (data) => {
    fs.writeFileSync(file, JSON.stringify(data));
    return spawnSync(process.execPath, [path.join(__dirname, '../js/solver.js'), file], { encoding: 'utf8' });
  };
  const map = level(['1c..'], ['..~*']);
  const out = JSON.parse(run(map).stdout);
  assert.equal(out.moves, '1r1r1r');
  assert.equal(out.category, 'ai');
  assert.equal(JSON.parse(run({ ...out, author: '甲' }).stdout).author, '甲');
  assert.equal(run({ ...out, moves: '1r' }).status, 1);
  assert.equal(run(level(['1#.'], ['..*'])).status, 1);
});
