/* 試玩介面：玩自己的設計或線上關卡，不會改到關卡內容。 */
(function (root) {
  'use strict';
  const E = root.HaulingEngine;
  const B = root.HaulingBoard;
  const G = root.HaulingGame;
  const $ = (id) => document.getElementById(id);
  const INFO = {
    1: '推動前方整排物件',
    2: '拉動身後的物件',
    3: '和前方第一個物件交換',
    4: '不怕怪物，保護相鄰隊友，有護盾能浮在水上',
    5: '帶著 5×5 內的物件走',
    6: '把撞到的東西變成水晶',
  };
  const DEATHS = {
    fire: ['被火龍燒死了', '每走一步，火龍都會朝面向噴火。'],
    goblin: ['被哥布林擊殺了', '每走一步，哥布林都會攻擊上下左右相鄰的格子。'],
    water: ['掉進水裡了', '在水上沒有護盾或紫光就會淹死；護盾每一步都要重新得到。'],
    smash: ['被打碎了', '站在黃光裡的英雄，往前走就會打碎正前方的東西。'],
    door: ['被門壓住了', '壓力板鬆開時，門會關上。'],
  };
  const KEYS = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  };

  const SPEED = 700; // 播放解答時每一步停多久（毫秒）

  const board = $('play-board');
  let level = null;
  let online = null; // 正在玩的線上關卡；試玩自己的設計時是 null
  // 每一步的狀態，最後一個是現在；by 是走到這裡的那一步。
  // 重新開始也算一筆（沒有 by），所以按錯了可以回到重新開始之前。
  let history = [];
  let active = null;
  let solution = null; // 正在看解答：{ frames, timer }，frames 是每一步的狀態，格式和 history 相同
  let images = []; // 現在鏡子會反射的東西，格式見 E.reflections

  const now = () => history[history.length - 1];
  /** 只有英雄能操作；變成水晶的英雄還在名單上，但不能操作。 */
  const canAct = (hero) => E.isHero(hero) && now().pieces.some((p) => p.form === hero && p.alive);
  const heroes = () => [...new Set(now().pieces.filter((p) => E.isHero(p.ch)).map((p) => p.ch))].sort();

  /** 這一輪走過的步驟：從最後一次重新開始算起。 */
  const steps = () => history.slice(history.findLastIndex((s) => !s.by) + 1).map((s) => s.by);

  function open(next, item = null) {
    closeSolution();
    level = next;
    online = item;
    $('play-about').hidden = !online;
    $('play-link').hidden = !online;
    $('play-ai').hidden = !root.Online.available;
    if (online) $('play-author').textContent = `${online.author} 設計，作者用 ${online.steps} 步通關${online.difficulty ? `，難度 ${root.Online.stars(online.difficulty)}` : ''}`;
    board.replaceChildren();
    history = [E.start(level)];
    active = heroes()[0];
    render();
  }

  // ---------- 解答 ----------

  const SOLVERS = { author: '作者', player: '玩家', ai: 'AI 直播' };

  /** 播放目前最短的解。history 只放到目前這一步，所以畫面和自己玩的時候共用。 */
  function showSolution(item, { moves, by }) {
    if (online !== item || $('play').hidden) return; // 等待時已經離開這一關
    const game = G.create(level);
    for (let i = 0; i < moves.length; i += 2) G.act(game, moves.slice(i, i + 2));
    closeSolution();
    solution = { frames: game.states.map((s, i) => (i ? { ...s, by: game.moves[i - 1] } : s)), timer: 0 };
    const length = game.moves.length;
    $('play-author').textContent = by === 'author'
      ? `目前最短的解是作者的 ${length} 步` : `目前最短的解是${SOLVERS[by]}的 ${length} 步，作者用 ${item.steps} 步`;
    $('play').classList.add('solving');
    history = [solution.frames[0]];
    toggleSolution();
  }

  function closeSolution() {
    pause();
    solution = null;
    $('play').classList.remove('solving');
  }

  function pause() {
    if (!solution) return;
    clearInterval(solution.timer);
    solution.timer = 0;
  }

  const atEnd = () => history.length === solution.frames.length;

  function toggleSolution() {
    if (solution.timer) pause();
    else {
      if (atEnd()) history = [solution.frames[0]];
      solution.timer = setInterval(() => seek(1, true), SPEED);
    }
    render();
  }

  /** 前進或後退一步；自己按的話就停止自動播放。 */
  function seek(step, auto = false) {
    const length = Math.min(Math.max(history.length + step, 1), solution.frames.length);
    history = solution.frames.slice(0, length);
    if (!auto || atEnd()) pause();
    render(step > 0 ? now().attacks : undefined);
  }

  function renderSolution() {
    const by = now().by;
    if (by && by !== E.INTERACT) [active] = by;
    $('steps').textContent = `解答：第 ${steps().length} / ${solution.frames.length - 1} 步`;
    $('solution-prev').disabled = history.length < 2;
    $('solution-next').disabled = atEnd();
    $('solution-play').textContent = solution.timer ? '暫停' : atEnd() ? '重播' : '播放';
  }

  // ---------- 操作 ----------

  function restart() {
    if (!steps().length) return;
    history.push(E.start(level));
    render();
  }

  function undo() {
    if (history.length < 2) return;
    const undone = history.pop();
    if (!canAct(active)) active = [undone.by?.[0], ...heroes()].find(canAct) ?? active;
    render();
  }

  function go(dir) {
    const next = E.move(level, now(), active, dir);
    if (!next) return;
    advance(next, E.encodeMove(active, dir));
  }

  function interact() {
    const next = E.interact(level, now(), images);
    if (!next) return;
    advance(next, E.INTERACT);
  }

  function advance(next, by) {
    history.push({ ...next, by });
    render(next.attacks);
    if (next.won && online) root.Online.submit(online, steps().join(''));
  }

  function select(hero) {
    if (!canAct(hero)) return;
    active = hero;
    render();
  }

  function cycle(step) {
    const list = heroes().filter(canAct);
    if (!list.length) return;
    select(list[(list.indexOf(active) + step + list.length) % list.length]);
  }

  function render(attacks) {
    const state = now();
    if (solution) renderSolution();
    else if (state.won && steps().length) root.Cleared.mark(level);
    const result = online && root.Online.resultOf(online);
    board.dataset.result = result || '';
    $('give-up').textContent = result ? '查看解答' : '放棄，查看解答';
    images = state.won || state.lost ? [] : E.reflections(level, state);
    B.draw(board, level, state, { active, attacks, guides: images });
    $('play-lasers').innerHTML = B.laserLegend(level, state);
    $('play-name').textContent = level.name || '未命名關卡';
    if (solution) { // 英雄和操作的按鈕都藏起來了
      $('result').hidden = true;
      return;
    }
    const monsters = state.pieces.filter((p) => E.isMonster(p.ch));
    $('steps').textContent = `${steps().length} 步${
      monsters.length ? `，剩 ${monsters.filter((p) => p.alive && p.form === p.ch).length} 隻怪物` : ''}`;
    $('play-undo').disabled = history.length < 2;
    $('restart').disabled = !steps().length;
    $('interact').disabled = !images.length || images.some((i) => i.blocked);
    $('heroes').innerHTML = heroes().map((ch) => {
      const all = state.pieces.filter((p) => p.ch === ch); // 分身共用一個按鈕
      return `<button type="button" data-hero="${ch}" title="${INFO[ch]}" aria-pressed="${ch === active}"${canAct(ch) ? '' : ' disabled'}>${
        B.pieceIcon(all.find((p) => p.alive && p.form === ch) || all[0])}${E.HERO_NAMES[ch]}${all.length > 1 ? `<b>×${all.length}</b>` : ''}</button>`;
    }).join('');
    renderResult(state);
  }

  function renderResult(state) {
    const box = $('result');
    box.hidden = !state.won && !state.lost;
    if (box.hidden) return;
    const victim = state.pieces.find((p) => E.isHero(p.ch) && !p.alive);
    box.querySelector('strong').textContent = state.won ? '通關！' : `${E.HERO_NAMES[victim.ch]}${DEATHS[victim.death][0]}`;
    box.querySelector('p').textContent = state.won
      ? `所有終點都站上英雄，共 ${steps().length} 步。` : `${DEATHS[victim.death][1]}回到上一步再試試。`;
    const button = (text, action, main) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.className = main ? 'main' : '';
      b.onclick = () => action();
      return b;
    };
    const canPublish = !online && root.Online.available && steps().length > 0;
    const publish = button(level.onlineId ? '更新線上版本' : '發布這一關',
      () => root.Online.publish(level, steps().join('')), true);
    box.querySelector('.row').replaceChildren(...(state.won
      ? [...(canPublish ? [publish] : []), button(online ? '回到線上關卡' : '回到設計', leave, !canPublish), button('再玩一次', restart)] : [button('回到上一步', undo, true), button('重新開始', restart)]));
  }

  const leave = () => root.App.setMode(online ? 'online' : 'design');

  function onKey(e) {
    if (solution) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'ArrowLeft') seek(-1);
      else if (e.code === 'ArrowRight') seek(1);
      else if (e.code === 'Escape') open(level, online);
      else return;
      return e.preventDefault();
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyZ') { e.preventDefault(); undo(); }
      return;
    }
    if (e.altKey) return;
    const digit = /^(?:Digit|Numpad)([1-6])$/.exec(e.code);
    if (KEYS[e.code]) { e.preventDefault(); go(KEYS[e.code]); }
    else if (digit) select(digit[1]);
    else if (e.code === 'Tab') { e.preventDefault(); cycle(e.shiftKey ? -1 : 1); }
    else if (e.code === 'KeyE' && !e.repeat) interact();
    else if (e.code === 'KeyZ') undo();
    else if (e.code === 'KeyR' && !e.repeat) restart();
    else if (e.code === 'Escape') leave();
  }

  $('play-undo').onclick = undo;
  $('restart').onclick = restart;
  $('interact').onclick = interact;
  $('play-link').onclick = () => root.Online.copyLink(online.id);
  $('give-up').onclick = () => {
    const item = online;
    root.Online.giveUp(item, (solution) => showSolution(item, solution));
  };
  $('solution-prev').onclick = () => seek(-1);
  $('solution-next').onclick = () => seek(1);
  $('solution-play').onclick = toggleSolution;
  $('solution-close').onclick = () => open(level, online);
  $('play-ai').onclick = () => root.Watch.invite(level);
  $('heroes').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) select(b.dataset.hero);
  });
  $('pad').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) go(b.dataset.dir);
  });
  board.addEventListener('click', (e) => {
    if (solution) return;
    const cell = B.cellAt(board, level, e);
    const piece = cell && now().pieces.find((p) => p.alive && p.x === cell.x && p.y === cell.y);
    if (piece) select(piece.form);
  });

  root.Play = { open, onKey, pause };
})(self);
