/* 設計介面：畫筆、復原／重做、地圖大小、關卡清單、匯入匯出。 */
(function (root) {
  'use strict';
  const E = root.HaulingEngine;
  const B = root.HaulingBoard;
  const $ = (id) => document.getElementById(id);
  const STORE = 'puzzle-maker/heroes-of-hauling/v1';
  const HISTORY_LIMIT = 200;

  const TOOLS = [
    { id: '1', name: '戰士', layer: 'objects', key: '1' },
    { id: '2', name: '盜賊', layer: 'objects', key: '2' },
    { id: '3', name: '法師', layer: 'objects', key: '3' },
    { id: '4', name: '祭司', layer: 'objects', key: 'Q' },
    { id: '5', name: '詩人', layer: 'objects', key: 'W' },
    { id: '6', name: '德魯伊', layer: 'objects', key: 'E' },
    { id: 'c', name: '水晶', layer: 'objects', key: '4' },
    { id: 'd', name: '鑽石', layer: 'objects', key: 'Z' },
    { id: 's', name: '石塊', layer: 'objects', key: 'B' },
    { id: 'goblin', name: '哥布林', layer: 'objects', key: 'G' },
    { id: 'dragon', name: '火龍', layer: 'objects', key: 'D' },
    { id: 'mirror', name: '鏡子', layer: 'objects', key: 'R' },
    { id: 'laser', name: '雷射', layer: 'objects', key: 'L' },
    { id: '#', name: '牆壁', layer: 'objects', key: '5' },
    { id: 'T', name: '樹叢', layer: 'objects', key: '6' },
    { id: '~', name: '水', layer: 'floor', key: 'S' },
    { id: '*', name: '終點', layer: 'floor', key: '7' },
    { id: 'plate', name: '壓力板', layer: 'floor', key: '8' },
    { id: 'door', name: '門', layer: 'floor', key: '9' },
    { id: 'o', name: '底座', layer: 'floor', key: 'X' },
    { id: 'M', name: '怪物門', layer: 'floor', key: 'M' },
    { id: 'fence', name: '鐵柵欄', key: 'F' },
    { id: 'erase', name: '橡皮擦', key: '0' },
  ];
  const ERASE_REACH = 0.2; // 清除時，離柵欄多近（格）算是點到柵欄
  const ERASER = '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M12 62 54 16l34 30-42 44H30z" fill="#f4a7a0"/><path d="M12 62 33 39l34 30-21 21H30z" fill="#fff" stroke="#8a5a55" stroke-width="4"/></svg>';
  const DIR_NAMES = { up: '上', down: '下', left: '左', right: '右' };
  const MIRROR_NAMES = { q: '左上', e: '右上', x: '右下', z: '左下' };
  const SIDES = { top: '上', bottom: '下', left: '左', right: '右' };

  const board = $('edit-board');
  const store = load();
  let tool = '#';
  let color = 'r';
  let facing = '>'; // 接下來放置的火龍面向
  let mirror = 'e'; // 接下來放置的鏡子朝向
  let laser = { color: 'r', dir: 'right' }; // 接下來放置的雷射
  let undoStack = [];
  let redoStack = [];
  let cursor = null; // 滑鼠或鍵盤所在的格子
  let edgeCursor = null; // 鐵柵欄工具指到的邊
  let stroke = null; // 正在拖曳的一筆；有 edge 表示這一筆在畫或清除鐵柵欄

  const level = () => store.levels[store.current];

  /**
   * 只存在這個瀏覽器、不屬於關卡格式的資料：
   * onlineId 是線上的編號，category 是所在的題庫，proof 是匯入時附的通關步驟，maker 是匯入時附的作者，
   * difficulty 是作者填的難度。
   */
  function plain({ onlineId: _, category: _c, proof: _p, maker: _m, difficulty: _d, ...lv }) {
    return lv;
  }
  function withExtras(lv, extras) {
    const texts = ['onlineId', 'category', 'proof', 'maker'].filter((k) => typeof extras[k] === 'string');
    const { difficulty } = extras;
    return {
      ...plain(lv),
      ...Object.fromEntries(texts.map((k) => [k, extras[k]])),
      ...([1, 2, 3, 4, 5].includes(difficulty) && { difficulty }),
    };
  }

  // ---------- 儲存 ----------

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE));
      const levels = saved.levels.map((l) => withExtras(E.parseLevel(l), l));
      if (levels.length) return { levels, current: levels[saved.current] ? saved.current : 0 };
    } catch { /* 沒有存檔、存檔損壞或瀏覽器不允許儲存：從範例開始 */ }
    return { levels: root.HaulingSamples.map((l) => E.parseLevel(l)), current: 0 };
  }

  let saveFailed = false;
  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(store));
      saveFailed = false;
    } catch {
      if (!saveFailed) root.App.toast('這個瀏覽器無法自動儲存，離開前請先匯出。');
      saveFailed = true;
    }
  }

  // ---------- 修改關卡 ----------

  const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

  function remember(before) {
    undoStack.push(before);
    if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
    redoStack = [];
  }

  function change(next) {
    if (same(next, level())) return;
    remember(level());
    store.levels[store.current] = next;
    save();
    render();
  }

  function timeTravel(from, to) {
    if (!from.length || stroke) return;
    to.push(level());
    store.levels[store.current] = from.pop();
    save();
    render();
  }
  const undo = () => timeTravel(undoStack, redoStack);
  const redo = () => timeTravel(redoStack, undoStack);

  function openLevel(index) {
    store.current = index;
    undoStack = [];
    redoStack = [];
    cursor = null;
    edgeCursor = null;
    save();
    render();
  }

  function addLevel(next) {
    store.levels.push(next);
    openLevel(store.levels.length - 1);
  }

  function apply(lv, { x, y }, erase) {
    if (erase || tool === 'erase') return E.erase(lv, x, y);
    return E.place(lv, x, y, TOOLS.find((t) => t.id === tool).layer, charOf(tool));
  }

  const laserChar = ({ color: c, dir }) => Object.keys(E.LASERS).find((ch) => E.LASERS[ch].color === c && E.LASERS[ch].dir === dir);

  /** 工具目前會放下的符號；壓力板、門、火龍、鏡子和雷射要看選了哪個顏色或面向。 */
  function charOf(id) {
    return { plate: color, door: color.toUpperCase(), goblin: 'g', dragon: facing, mirror, laser: laserChar(laser) }[id] || id;
  }

  // ---------- 畫面 ----------

  function render() {
    const lv = level();
    drawBoard();
    if ($('level-name').value !== lv.name) $('level-name').value = lv.name;
    $('undo').disabled = !undoStack.length;
    $('redo').disabled = !redoStack.length;
    $('delete-level').disabled = store.levels.length < 2;
    $('size').textContent = `${E.widthOf(lv)} × ${E.heightOf(lv)}`;
    for (const b of $('resize').querySelectorAll('button')) {
      b.disabled = E.resize(lv, b.dataset.side, Number(b.dataset.delta)) === lv;
    }
    const issues = E.check(lv);
    $('issues').replaceChildren(...(issues.length ? issues : [{ level: 'ok', text: '沒有發現問題，可以試玩。' }]).map((i) => {
      const li = document.createElement('li');
      li.className = i.level;
      li.textContent = i.text;
      return li;
    }));
    renderLevels();
  }

  function renderLevels() {
    $('levels').replaceChildren(...store.levels.map((l, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = l.name || '未命名關卡';
      b.setAttribute('aria-pressed', i === store.current);
      b.onclick = () => openLevel(i);
      li.append(b);
      return li;
    }));
  }

  function drawBoard() {
    const state = E.start(level());
    B.draw(board, level(), state, { showFire: true, guides: E.reflections(level(), state) });
    drawCursor();
  }

  function drawCursor() {
    if (edgeCursor) {
      const { kind, x, y } = edgeCursor;
      const [left, top, w, h] = kind === 'v' ? [x * 100 + 86, y * 100, 28, 100] : [x * 100, y * 100 + 86, 100, 28];
      board.querySelector('.overlay').innerHTML =
        `<rect class="cursor" x="${left}" y="${top}" width="${w}" height="${h}" rx="8"/>`;
      return;
    }
    board.querySelector('.overlay').innerHTML = cursor
      ? `<rect class="cursor" x="${cursor.x * 100 + 4}" y="${cursor.y * 100 + 4}" width="92" height="92" rx="6"/>` : '';
  }

  function renderTools() {
    $('palette').innerHTML = TOOLS.map((t) => `<button type="button" data-tool="${t.id}" aria-pressed="${t.id === tool}">${
        t.layer ? B.icon(t.layer, charOf(t.id)) : t.id === 'fence' ? B.FENCE_ICON : ERASER}<span>${t.name}</span><kbd>${t.key}</kbd></button>`).join('');
    $('facings').innerHTML = Object.entries(E.DRAGONS).map(([ch, dir]) =>
      `<button type="button" data-facing="${ch}" aria-pressed="${ch === facing}" aria-label="面向${DIR_NAMES[dir]}" title="面向${DIR_NAMES[dir]}">${B.icon('objects', ch)}</button>`).join('');
    $('mirrors').innerHTML = Object.entries(MIRROR_NAMES).map(([ch, name]) =>
      `<button type="button" data-mirror="${ch}" aria-pressed="${ch === mirror}" aria-label="朝${name}" title="朝${name}">${B.icon('objects', ch)}</button>`).join('');
    $('laser-colors').innerHTML = E.LASER_COLORS.map((c) => {
      const text = `${E.LASER_NAMES[c]}：${B.LASER[c].name}`;
      return `<button type="button" data-color="${c}" aria-pressed="${c === laser.color}" aria-label="${text}" title="${text}">${B.icon('objects', laserChar({ ...laser, color: c }))}</button>`;
    }).join('');
    $('laser-dirs').innerHTML = Object.keys(E.DIRS).map((dir) =>
      `<button type="button" data-dir="${dir}" aria-pressed="${dir === laser.dir}" aria-label="朝${DIR_NAMES[dir]}" title="朝${DIR_NAMES[dir]}">${B.icon('objects', laserChar({ ...laser, dir }))}</button>`).join('');
    $('colors').innerHTML = E.COLORS.map((c) =>
      `<button type="button" data-color="${c}" aria-pressed="${c === color}" aria-label="${E.COLOR_NAMES[c]}色" title="${E.COLOR_NAMES[c]}色">${B.icon('floor', c)}</button>`).join('');
  }

  function pickTool(id) {
    tool = id;
    edgeCursor = null;
    renderTools();
    drawCursor();
  }

  function pickColor(c) {
    color = c;
    pickTool(tool === 'door' ? 'door' : 'plate');
  }

  function pickFacing(ch) {
    facing = ch;
    pickTool('dragon');
  }

  function pickMirror(ch) {
    mirror = ch;
    pickTool('mirror');
  }

  function pickLaser(next) {
    laser = { ...laser, ...next };
    pickTool('laser');
  }

  // ---------- 滑鼠與觸控 ----------

  /** 指標移動太快時會跳格，所以把兩點之間的格子補齊。 */
  function cellsBetween(a, b) {
    const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    return Array.from({ length: n }, (_, i) => ({
      x: Math.round(a.x + ((b.x - a.x) * (i + 1)) / n),
      y: Math.round(a.y + ((b.y - a.y) * (i + 1)) / n),
    }));
  }

  function paint(cells) {
    let next = level();
    for (const c of cells) {
      const key = `${c.x},${c.y}`;
      if (stroke.done.has(key)) continue; // 同一筆不重複處理，橡皮擦才不會一次清掉兩層
      stroke.done.add(key);
      next = apply(next, c, stroke.erase);
    }
    store.levels[store.current] = next;
    drawBoard();
  }

  /** 這次按下是不是針對鐵柵欄：用柵欄工具，或在清除時點到現有的柵欄。 */
  function edgeForPress(e, erase) {
    const near = B.edgeNear(board, level(), e);
    if (!near) return null;
    if (tool === 'fence') return near.edge;
    return erase && near.distance <= ERASE_REACH && E.hasFence(level(), near.edge) ? near.edge : null;
  }

  /** 一筆鐵柵欄只沿著起點那條線走，拖曳時不會歪到旁邊的邊上。 */
  function paintFence(cell) {
    const { kind, x, y } = stroke.edge;
    const [axis, to] = kind === 'v' ? ['y', cell.y] : ['x', cell.x];
    let next = level();
    const step = Math.sign(to - stroke.at) || 1;
    for (let i = stroke.at; i !== to + step; i += step) next = E.setFence(next, { kind, x, y, [axis]: i }, !stroke.erase);
    stroke.at = to;
    edgeCursor = tool === 'fence' ? { kind, x, y, [axis]: to } : null;
    store.levels[store.current] = next;
    drawBoard();
  }

  function endStroke() {
    if (!stroke) return;
    const { before } = stroke;
    stroke = null;
    if (same(before, level())) return;
    remember(before);
    save();
    render();
  }

  board.addEventListener('pointerdown', (e) => {
    const cell = B.cellAt(board, level(), e);
    if (!cell || stroke || (e.button !== 0 && e.button !== 2)) return;
    const erase = e.button === 2 || tool === 'erase';
    const edge = edgeForPress(e, erase);
    if (tool === 'fence' && !edge) return;
    board.setPointerCapture(e.pointerId);
    cursor = cell;
    stroke = { pointer: e.pointerId, erase, last: cell, before: level(), done: new Set(), edge };
    if (edge) {
      stroke.at = edge.kind === 'v' ? edge.y : edge.x;
      paintFence(cell);
    } else {
      paint([cell]);
    }
  });
  board.addEventListener('pointermove', (e) => {
    if (stroke && e.pointerId !== stroke.pointer) return;
    const cell = B.cellAt(board, level(), e);
    if (tool === 'fence' && !stroke) {
      cursor = cell;
      edgeCursor = B.edgeNear(board, level(), e)?.edge || null;
      return drawCursor();
    }
    if (!cell || (cursor && cell.x === cursor.x && cell.y === cursor.y)) return;
    cursor = cell;
    if (!stroke) return drawCursor();
    if (stroke.edge) return paintFence(cell);
    const cells = cellsBetween(stroke.last, cell);
    stroke.last = cell;
    paint(cells);
  });
  for (const type of ['pointerup', 'pointercancel']) {
    board.addEventListener(type, (e) => { if (stroke && e.pointerId === stroke.pointer) endStroke(); });
  }
  board.addEventListener('pointerleave', () => { if (!stroke) { cursor = null; edgeCursor = null; drawCursor(); } });
  board.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- 鍵盤 ----------

  function onKey(e) {
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if (e.code === 'KeyY') { e.preventDefault(); redo(); }
      return;
    }
    if (e.altKey) return;
    const key = /^(?:Digit|Numpad|Key)(\w)$/.exec(e.code)?.[1];
    const picked = TOOLS.find((t) => t.key === key);
    if (picked?.id === 'dragon' && tool === 'dragon') { // 再按一次 D：順時針轉向
      return pickFacing({ '^': '>', '>': 'v', v: '<', '<': '^' }[facing]);
    }
    if (picked?.id === 'mirror' && tool === 'mirror') return pickMirror({ q: 'e', e: 'x', x: 'z', z: 'q' }[mirror]);
    if (picked?.id === 'laser' && tool === 'laser') return pickLaser({ dir: { up: 'right', right: 'down', down: 'left', left: 'up' }[laser.dir] });
    if (picked) return pickTool(picked.id);
    if (e.code === 'KeyC' && tool === 'laser') return pickLaser({ color: E.LASER_COLORS[(E.LASER_COLORS.indexOf(laser.color) + 1) % E.LASER_COLORS.length] });
    if (e.code === 'KeyC') return pickColor(E.COLORS[(E.COLORS.indexOf(color) + 1) % E.COLORS.length]);
    if (e.code === 'KeyP') return root.App.setMode('play');
    if (document.activeElement !== board || stroke) return;
    const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.code];
    if (dir) {
      e.preventDefault();
      const [dx, dy] = E.DIRS[dir];
      edgeCursor = null;
      if (e.shiftKey) { // Shift＋方向鍵：切換游標那一側的鐵柵欄
        const edge = cursor && E.edgeOf(level(), cursor.x, cursor.y, dx, dy);
        if (edge) change(E.setFence(level(), edge, !E.hasFence(level(), edge)));
        return;
      }
      const clamp = (v, max) => Math.min(Math.max(v, 0), max - 1);
      cursor = cursor
        ? { x: clamp(cursor.x + dx, E.widthOf(level())), y: clamp(cursor.y + dy, E.heightOf(level())) }
        : { x: 0, y: 0 };
      drawCursor();
    } else if (cursor && !(e.code === 'Space' && tool === 'fence') && ['Space', 'Delete', 'Backspace'].includes(e.code)) {
      e.preventDefault();
      change(apply(level(), cursor, e.code !== 'Space'));
    }
  }

  // ---------- 按鈕與對話框 ----------

  $('palette').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) pickTool(b.dataset.tool);
  });
  $('colors').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) pickColor(b.dataset.color);
  });
  $('facings').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) pickFacing(b.dataset.facing);
  });
  $('mirrors').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) pickMirror(b.dataset.mirror);
  });
  $('laser-colors').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) pickLaser({ color: b.dataset.color });
  });
  $('laser-dirs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) pickLaser({ dir: b.dataset.dir });
  });
  $('undo').onclick = undo;
  $('redo').onclick = redo;
  $('clear').onclick = () => {
    const lv = level();
    change(withExtras(E.createLevel(lv.name, E.widthOf(lv), E.heightOf(lv)), lv));
  };
  $('level-name').addEventListener('input', (e) => {
    // 名稱不進復原紀錄，避免每打一個字就佔一步。
    store.levels[store.current] = { ...level(), name: e.target.value };
    save();
    renderLevels();
  });

  $('resize').innerHTML = Object.entries(SIDES).map(([side, name]) => `<div><span>${name}</span>
    <button type="button" data-side="${side}" data-delta="-1" aria-label="${name}側減少一格">−</button>
    <button type="button" data-side="${side}" data-delta="1" aria-label="${name}側增加一格">+</button></div>`).join('');
  $('resize').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) change(E.resize(level(), b.dataset.side, Number(b.dataset.delta)));
  });

  $('new-level').onclick = () => addLevel(E.createLevel(`關卡 ${store.levels.length + 1}`, 8, 7));
  $('copy-level').onclick = () => addLevel({ ...plain(level()), name: `${level().name}（副本）`.slice(0, 60) });
  $('delete-level').onclick = () => {
    openDialog({
      title: '刪除關卡',
      text: `要刪除「${level().name || '未命名關卡'}」嗎？刪除後無法復原。`,
      ok: '刪除',
      onOk: () => {
        store.levels.splice(store.current, 1);
        openLevel(Math.max(0, store.current - 1));
        $('dialog').close();
      },
    });
  };

  function openDialog({ title, text, data, ok, onOk, file, onFile }) {
    $('dialog-title').textContent = title;
    $('dialog-text').textContent = text;
    $('dialog-data').hidden = data === undefined;
    $('dialog-data').value = data || '';
    $('dialog-error').textContent = '';
    $('dialog-ok').textContent = ok;
    $('dialog-ok').onclick = onOk;
    $('dialog-file').hidden = !file;
    $('dialog-file').textContent = file || '';
    $('dialog-file').onclick = onFile || null;
    $('dialog').showModal();
  }

  // ---------- 和線上關卡的對應 ----------

  $('publish-level').onclick = () => {
    if (!root.Online.available) return root.App.toast(root.Online.OFFLINE);
    const { proof } = level();
    if (proof && publishProof()) return;
    root.App.setMode('play');
    if (!$('play').hidden) root.App.toast(proof ? '地圖改過，原本的證明過不了關了。自己通關一次就能發布。' : '自己通關一次，就能發布這個關卡。');
  };

  /** 用匯入時附的證明發布。地圖可能改過，所以每次都重新驗證；過不了就回傳 false。 */
  function publishProof() {
    const { proof, ...lv } = level();
    if (E.check(lv).some((i) => i.level === 'error') || E.checkProof(lv, proof)) return false;
    root.Online.publish(lv, proof, true);
    return true;
  }

  /** 剛發布的就是目前的關卡。復原紀錄也要記住編號，復原之後才還是同一個線上關卡。 */
  function published(id, name, category, difficulty) {
    const link = (l) => withExtras(l, { ...l, onlineId: id, category, difficulty });
    store.levels[store.current] = { ...link(level()), name };
    undoStack = undoStack.map(link);
    redoStack = redoStack.map(link);
    save();
  }

  function unlink(id) {
    const drop = (l) => (l.onlineId === id ? withExtras(l, { ...l, onlineId: null }) : l);
    store.levels = store.levels.map(drop);
    undoStack = undoStack.map(drop);
    redoStack = redoStack.map(drop);
    save();
  }

  /** 線上關卡改了名稱或難度後，原稿也跟著改，之後更新才不會又變回舊的。原稿已經另外取名的，名稱就不動。 */
  function renamed(id, from, to, difficulty) {
    const apply = (l) => (l.onlineId === id ? withExtras({ ...l, name: l.name === from ? to : l.name }, { ...l, difficulty }) : l);
    store.levels = store.levels.map(apply);
    undoStack = undoStack.map(apply);
    redoStack = redoStack.map(apply);
    save();
  }

  /** 線上的這個版本是不是用匯入的步驟發布的；原稿已經不在時無法得知，當作不是。 */
  function importedOnline(item) {
    return store.levels.some((l) => l.onlineId === item.id && l.proof && !E.checkProof(item.level, l.proof));
  }

  /** 修改自己的線上關卡：這個瀏覽器還有原稿就開原稿，沒有才從線上複製一份。 */
  function openOnline(item) {
    const index = store.levels.findIndex((l) => l.onlineId === item.id);
    if (index >= 0) openLevel(index);
    else addLevel(withExtras(item.level, { onlineId: item.id, category: item.category, difficulty: item.difficulty }));
  }

  const embedded = root.top !== root; // 嵌在別的頁面時，瀏覽器會擋下載

  $('export').onclick = () => {
    const text = JSON.stringify(plain(level()), null, 2);
    openDialog({
      title: '匯出關卡',
      text: '複製這段資料，之後可以用「匯入」貼回來。',
      data: text,
      ok: '複製',
      onOk: async () => {
        try {
          await navigator.clipboard.writeText(text);
          $('dialog').close();
          root.App.toast('已複製關卡資料。');
        } catch {
          $('dialog-data').select();
          $('dialog-error').textContent = '無法自動複製，請按 Ctrl+C（Mac 是 ⌘C）。';
        }
      },
      file: embedded ? '' : '下載檔案',
      onFile: () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        a.download = `${level().name.replace(/[\\/:*?"<>|]/g, '_') || 'level'}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      },
    });
  };

  /** 內容可以是單純的地圖，或附有證明的 { level, moves, author, category, difficulty }。證明過不了就丟出錯誤。 */
  function readImport(text) {
    let data;
    try {
      data = JSON.parse(text.replace(/^\s*```\w*\s*|\s*```\s*$/g, '')); // AI 的回答常常包在程式碼區塊裡
    } catch {
      throw new Error('這不是有效的 JSON。');
    }
    if (!data?.level) {
      if (data?.moves !== undefined) throw new Error('有附證明時，地圖要放在 level 裡面：{ "level": 地圖, "moves": "步驟" }。');
      return { level: E.parseLevel(data) };
    }
    const next = E.parseLevel(data.level);
    if (data.moves === undefined) return { level: next };
    const problem = E.check(next).find((i) => i.level === 'error')?.text || E.checkProof(next, data.moves);
    if (problem) throw new Error(`${problem}（只想匯入地圖的話，請刪掉 moves。）`);
    return { level: next, moves: data.moves, author: data.author, category: data.category === 'ai' ? 'ai' : undefined, difficulty: data.difficulty };
  }

  function importText(text) {
    try {
      const { level: next, moves, author, category, difficulty } = readImport(text);
      addLevel(withExtras(next, { proof: moves, maker: author, category, difficulty }));
      $('dialog').close();
      if (moves === undefined) return root.App.toast('已匯入為新關卡。');
      root.App.toast(`證明通過，共 ${moves.length / 2} 步，已匯入為新關卡。`);
      if (root.Online.available) publishProof();
    } catch (err) {
      $('dialog-error').textContent = err.message;
    }
  }
  $('import').onclick = () => openDialog({
    title: '匯入關卡',
    text: '貼上關卡資料，或選擇檔案。只有地圖會新增一個關卡；如果附有通關步驟（例如 AI 出的題目），驗證通過就能直接發布。',
    data: '',
    ok: '匯入',
    onOk: () => importText($('dialog-data').value),
    file: '選擇檔案',
    onFile: () => $('file').click(),
  });
  $('file').onchange = async (e) => {
    const [file] = e.target.files;
    if (file) importText(await file.text());
    e.target.value = '';
  };

  root.Editor = { level, onKey, render, openDialog, published, unlink, renamed, importedOnline, openOnline, init() { renderTools(); render(); } };
})(self);
