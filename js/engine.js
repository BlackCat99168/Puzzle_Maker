/*
 * 搬運英雄規則引擎。沒有任何畫面相依，瀏覽器與 Node 都能使用。
 *
 * 關卡格式（JSON）：
 *   floor   每列一個字串，地面層： . 空地  * 終點  r y b p 壓力板  R Y B P 門  M 怪物門
 *   objects 每列一個字串，物件層： . 無  # 牆壁  T 樹叢  c 水晶  1 戰士  2 盜賊  3 法師
 *           g 哥布林  ^ v < > 火龍（符號就是面向）
 *   fences  鐵柵欄，放在兩格之間的邊上（. 無  x 有）；舊關卡可以沒有這個欄位
 *     v[y][x] 在 (x, y) 與 (x+1, y) 之間的直邊，共 高 列、每列 寬-1 個
 *     h[y][x] 在 (x, y) 與 (x, y+1) 之間的橫邊，共 高-1 列、每列 寬 個
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HaulingEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GAME = 'heroes-of-hauling';
  const MIN_SIZE = 1;
  const MAX_SIZE = 20;
  const MAX_MOVES = 2000; // 線上驗證最多接受幾步
  const COLORS = ['r', 'y', 'b', 'p'];
  const HEROES = { 1: 'warrior', 2: 'thief', 3: 'wizard' };
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const DRAGONS = { '^': 'up', v: 'down', '<': 'left', '>': 'right' };
  const FLOOR_CHARS = '.*rybpRYBPM';
  const OBJECT_CHARS = '.#Tc123g^v<>';

  const isHero = (ch) => ch in HEROES;
  const isMonster = (ch) => ch === 'g' || ch in DRAGONS;
  const isSolid = (ch) => ch === '#' || ch === 'T';
  const isPlate = (ch) => COLORS.includes(ch);
  const isDoor = (ch) => ch !== '.' && ch !== '*' && !isPlate(ch);

  // ---------- 關卡資料 ----------

  const emptyRows = (width, height) => Array.from({ length: height }, () => '.'.repeat(width));
  const noFences = (w, h) => ({ v: emptyRows(w - 1, h), h: emptyRows(w, h - 1) });

  function createLevel(name, width, height) {
    const rows = () => emptyRows(width, height);
    return { game: GAME, version: 1, name, floor: rows(), objects: rows(), fences: noFences(width, height) };
  }

  const widthOf = (level) => level.floor[0].length;
  const heightOf = (level) => level.floor.length;

  function setChar(rows, x, y, ch) {
    return rows.map((row, i) => (i === y ? row.slice(0, x) + ch + row.slice(x + 1) : row));
  }

  /** 在一格放上物件或地面，回傳新的關卡。牆壁與樹叢會佔滿整格；每位英雄只會有一個。 */
  function place(level, x, y, layer, ch) {
    let { floor, objects } = level;
    if (layer === 'objects') {
      if (isHero(ch)) objects = objects.map((row) => row.replace(ch, '.'));
      objects = setChar(objects, x, y, ch);
      if (isSolid(ch)) floor = setChar(floor, x, y, '.');
    } else {
      floor = setChar(floor, x, y, ch);
      if (ch !== '.' && isSolid(objects[y][x])) objects = setChar(objects, x, y, '.');
    }
    return { ...level, floor, objects };
  }

  /** 先清掉上層的物件，沒有物件才清地面。 */
  function erase(level, x, y) {
    return place(level, x, y, level.objects[y][x] !== '.' ? 'objects' : 'floor', '.');
  }

  /** 在一條邊上放置（on = true）或移除鐵柵欄。kind 是 'v' 或 'h'，座標見檔案開頭。 */
  function setFence(level, { kind, x, y }, on) {
    return { ...level, fences: { ...level.fences, [kind]: setChar(level.fences[kind], x, y, on ? 'x' : '.') } };
  }

  /** 從 (x, y) 往 (dx, dy) 走一格時跨過的邊；在地圖最外圍則回傳 null。 */
  function edgeOf(level, x, y, dx, dy) {
    const edge = dx ? { kind: 'v', x: dx > 0 ? x : x - 1, y } : { kind: 'h', x, y: dy > 0 ? y : y - 1 };
    return level.fences[edge.kind][edge.y]?.[edge.x] === undefined ? null : edge;
  }

  const hasFence = (level, edge) => edge !== null && level.fences[edge.kind][edge.y][edge.x] === 'x';

  /** 從某一側增加（+1）或移除（-1）一列／一欄。超出尺寸限制時回傳原關卡。 */
  function resize(level, side, delta) {
    const vertical = side === 'top' || side === 'bottom';
    const size = (vertical ? heightOf(level) : widthOf(level)) + delta;
    if (size < MIN_SIZE || size > MAX_SIZE) return level;
    const change = (rows, width) => {
      const blank = '.'.repeat(width);
      if (side === 'top') return delta > 0 ? [blank, ...rows] : rows.slice(1);
      if (side === 'bottom') return delta > 0 ? [...rows, blank] : rows.slice(0, -1);
      if (side === 'left') return rows.map((r) => (delta > 0 ? '.' + r : r.slice(1)));
      return rows.map((r) => (delta > 0 ? r + '.' : r.slice(0, -1)));
    };
    const w = widthOf(level);
    return {
      ...level,
      floor: change(level.floor, w),
      objects: change(level.objects, w),
      fences: { v: change(level.fences.v, w - 1), h: change(level.fences.h, w) },
    };
  }

  /** 檢查外部資料並回傳乾淨的關卡；格式不對就丟出可直接顯示的錯誤。 */
  function parseLevel(data) {
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch {
        throw new Error('這不是有效的 JSON。');
      }
    }
    if (!data || data.game !== GAME) throw new Error('這不是「搬運英雄」的關卡資料。');
    if (data.version !== 1) throw new Error('不支援這個關卡版本。');
    const { floor, objects } = data;
    const isRows = (v) => Array.isArray(v) && v.every((r) => typeof r === 'string');
    if (!isRows(floor) || !isRows(objects)) throw new Error('關卡缺少地圖資料。');
    const h = floor.length;
    const w = h ? floor[0].length : 0;
    if (h < MIN_SIZE || w < MIN_SIZE || h > MAX_SIZE || w > MAX_SIZE) {
      throw new Error(`地圖的長寬必須在 ${MIN_SIZE} 到 ${MAX_SIZE} 格之間。`);
    }
    if (objects.length !== h || [...floor, ...objects].some((r) => r.length !== w)) {
      throw new Error('地圖每一列的長度不一致。');
    }
    if ([...floor.join('')].some((c) => !FLOOR_CHARS.includes(c)) ||
        [...objects.join('')].some((c) => !OBJECT_CHARS.includes(c))) {
      throw new Error('地圖裡有無法辨識的符號。');
    }
    for (const hero of Object.keys(HEROES)) {
      if (objects.join('').split(hero).length > 2) throw new Error('同一位英雄出現了兩次以上。');
    }
    if (floor.some((r, y) => [...r].some((c, x) => c !== '.' && isSolid(objects[y][x])))) {
      throw new Error('牆壁或樹叢不能和地面機關放在同一格。');
    }
    const fences = data.fences === undefined ? noFences(w, h) : data.fences;
    const fits = (rows, width, height) => isRows(rows) && rows.length === height &&
      rows.every((r) => r.length === width && /^[.x]*$/.test(r));
    if (!fences || !fits(fences.v, w - 1, h) || !fits(fences.h, w, h - 1)) {
      throw new Error('鐵柵欄的資料和地圖大小不符。');
    }
    const name = typeof data.name === 'string' ? data.name.slice(0, 60) : '';
    return {
      game: GAME,
      version: 1,
      name: name || '未命名關卡',
      floor: [...floor],
      objects: [...objects],
      fences: { v: [...fences.v], h: [...fences.h] },
    };
  }

  // ---------- 遊戲進行 ----------

  /*
   * state = { pieces, open, attacks, lost, won }
   *   pieces  可移動的東西 { id, ch, x, y, alive, death }，順序固定，方便畫面做動畫
   *           death 是死因：'fire'、'goblin' 或 'door'
   *   open    各顏色的門與怪物門（m）是否開著
   *   attacks 這一步造成擊殺的攻擊，格式見 findAttacks
   *   lost    是否有英雄死亡
   */
  function start(level) {
    const pieces = [];
    level.objects.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch !== '.' && !isSolid(ch)) pieces.push({ id: pieces.length, ch, x, y, alive: true });
    }));
    const state = { pieces, open: openDoors(level, pieces), attacks: [], lost: false, won: false };
    state.won = isWon(level, pieces);
    return state;
  }

  const pieceAt = (pieces, x, y) => pieces.find((p) => p.alive && p.x === x && p.y === y);

  /** 同色壓力板全部被壓住，該色的門才會打開；沒有壓力板的門永遠關著。怪物全部死亡時怪物門打開。 */
  function openDoors(level, pieces) {
    const plates = {};
    level.floor.forEach((row, y) => [...row].forEach((ch, x) => {
      if (isPlate(ch)) (plates[ch] ||= []).push(Boolean(pieceAt(pieces, x, y)));
    }));
    const open = Object.fromEntries(COLORS.map((c) => [c, Boolean(plates[c]) && plates[c].every(Boolean)]));
    open.m = !pieces.some((p) => p.alive && isMonster(p.ch));
    return open;
  }

  function isWon(level, pieces) {
    const heroes = pieces.filter((p) => isHero(p.ch));
    return heroes.length > 0 && heroes.every((p) => p.alive && level.floor[p.y][p.x] === '*');
  }

  /** 牆壁、樹叢、關著的門與地圖外面都會擋住移動和法師的視線。 */
  function isBlocked(level, open, x, y) {
    if (y < 0 || x < 0 || y >= heightOf(level) || x >= widthOf(level)) return true;
    if (isSolid(level.objects[y][x])) return true;
    const floor = level.floor[y][x];
    return isDoor(floor) && !open[floor.toLowerCase()];
  }

  /**
   * 找出所有怪物此刻的攻擊：[{ kind: 'fire' | 'goblin', dir, cells: [[x, y]], hits: [piece id] }]。
   * 火焰只殺死碰到的第一個英雄或怪物，會被水晶、牆壁、樹叢與關著的門擋住，但能穿過鐵柵欄。
   * 哥布林攻擊上下左右相鄰的英雄與怪物，隔著鐵柵欄打不到。
   */
  function findAttacks(level, pieces, open) {
    const attacks = [];
    const canDie = (p) => p && (isHero(p.ch) || isMonster(p.ch));
    for (const p of pieces) {
      if (!p.alive || !isMonster(p.ch)) continue;
      const dragon = p.ch in DRAGONS;
      for (const dir of dragon ? [DRAGONS[p.ch]] : Object.keys(DIRS)) {
        const [dx, dy] = DIRS[dir];
        const cells = [];
        const hits = [];
        let { x, y } = p;
        do {
          if (!dragon && hasFence(level, edgeOf(level, x, y, dx, dy))) break;
          x += dx;
          y += dy;
          if (isBlocked(level, open, x, y)) break;
          const target = pieceAt(pieces, x, y);
          if (target && !canDie(target)) break;
          cells.push([x, y]);
          if (target) hits.push(target.id);
        } while (dragon && !hits.length);
        if (dragon || hits.length) attacks.push({ kind: dragon ? 'fire' : 'goblin', dir, cells, hits });
      }
    }
    return attacks;
  }

  /** 英雄往一個方向行動。回傳新的狀態；如果什麼都沒動就回傳 null。 */
  function move(level, state, heroChar, dir) {
    if (state.won || state.lost) return null;
    const hero = state.pieces.find((p) => p.ch === heroChar && p.alive);
    if (!hero) return null;
    const [dx, dy] = DIRS[dir];
    const blocked = (x, y) => isBlocked(level, state.open, x, y);
    const at = (x, y) => pieceAt(state.pieces, x, y);
    const fenced = (x, y) => hasFence(level, edgeOf(level, x, y, dx, dy)); // 從 (x, y) 往前的邊
    const nx = hero.x + dx;
    const ny = hero.y + dy;
    const target = new Map(); // piece id -> [x, y]

    if (heroChar === '3') {
      // 法師：和前方直線上第一個物件交換；前方沒有物件就走一步。
      // 魔法可以穿越鐵柵欄，走路不行。
      let x = nx;
      let y = ny;
      while (!blocked(x, y) && !at(x, y)) { x += dx; y += dy; }
      if (!blocked(x, y)) {
        target.set(hero.id, [x, y]);
        target.set(at(x, y).id, [hero.x, hero.y]);
      } else if (!blocked(nx, ny) && !fenced(hero.x, hero.y)) {
        target.set(hero.id, [nx, ny]);
      }
    } else {
      // 戰士：推動前方相連的整排物件。盜賊不能推。任何一個要跨過鐵柵欄，整排就不動。
      let x = nx;
      let y = ny;
      const row = [hero];
      while (!blocked(x, y) && at(x, y)) { row.push(at(x, y)); x += dx; y += dy; }
      const canGo = !blocked(x, y) && !row.some((p) => fenced(p.x, p.y)) && (heroChar === '1' || row.length === 1);
      if (canGo) {
        for (const p of row) target.set(p.id, [p.x + dx, p.y + dy]);
        if (heroChar === '2') {
          const behind = at(hero.x - dx, hero.y - dy);
          if (behind && !fenced(behind.x, behind.y)) target.set(behind.id, [hero.x, hero.y]);
        }
      }
    }
    if (!target.size) return null;

    const moved = state.pieces.map((p) => {
      const to = target.get(p.id);
      return to ? { ...p, x: to[0], y: to[1] } : p;
    });
    // 1. 移動完，所有怪物同時攻擊，所以互相打得到的怪物會同歸於盡。這時門還是移動前的狀態。
    const attacks = findAttacks(level, moved, state.open).filter((a) => a.hits.length);
    const death = new Map(attacks.flatMap((a) => a.hits.map((id) => [id, a.kind])));
    const fought = moved.map((p) => (death.has(p.id) ? { ...p, alive: false, death: death.get(p.id) } : p));
    // 2. 再更新門；門關上時，格子裡的水晶、怪物和英雄都會被壓壞。
    const doors = openDoors(level, fought);
    const pieces = fought.map((p) => (p.alive && isBlocked(level, doors, p.x, p.y) ? { ...p, alive: false, death: 'door' } : p));
    const open = openDoors(level, pieces); // 最後一隻怪物可能是被門壓死的
    const lost = pieces.some((p) => isHero(p.ch) && !p.alive);
    return { pieces, open, attacks, lost, won: isWon(level, pieces) };
  }

  // ---------- 通關紀錄 ----------

  const MOVE_DIRS = Object.fromEntries(Object.keys(DIRS).map((dir) => [dir[0], dir])); // u d l r

  /** 一步寫成「英雄＋方向」兩個字，例如戰士往上是 1u；整場紀錄就是把它們接起來。 */
  const encodeMove = (heroChar, dir) => heroChar + dir[0];

  /** 從頭重播通關紀錄，回傳最後的狀態；紀錄格式不對或有走不動的一步就回傳 null。 */
  function replay(level, moves) {
    if (typeof moves !== 'string' || moves.length > MAX_MOVES * 2 || !/^(?:[123][udlr])*$/.test(moves)) return null;
    let state = start(level);
    for (let i = 0; state && i < moves.length; i += 2) state = move(level, state, moves[i], MOVE_DIRS[moves[i + 1]]);
    return state;
  }

  // ---------- 設計檢查 ----------

  const HERO_NAMES = { 1: '戰士', 2: '盜賊', 3: '法師' };
  const COLOR_NAMES = { r: '紅', y: '黃', b: '藍', p: '紫' };

  /** 回傳 [{ level: 'error' | 'warning', text }]。error 代表無法試玩。 */
  function check(level) {
    const issues = [];
    const add = (severity, text) => issues.push({ level: severity, text });
    const state = start(level);
    const floor = level.floor.join('');
    const heroes = state.pieces.filter((p) => isHero(p.ch)).length;
    const goals = floor.split('*').length - 1;
    if (!heroes) add('error', '還沒有放置英雄。');
    if (state.pieces.some((p) => isBlocked(level, state.open, p.x, p.y))) {
      add('error', '有英雄、怪物或水晶一開始就卡在關著的門裡。');
    }
    if (goals < heroes) add('warning', `有 ${heroes} 位英雄，但只有 ${goals} 個終點，無法通關。`);
    for (const c of COLORS) {
      const plate = floor.includes(c);
      const door = floor.includes(c.toUpperCase());
      if (door && !plate) add('warning', `${COLOR_NAMES[c]}門沒有對應的壓力板，永遠不會打開。`);
      if (plate && !door) add('warning', `${COLOR_NAMES[c]}壓力板沒有對應的門。`);
    }
    if (floor.includes('M') && state.open.m) add('warning', '場上沒有怪物，怪物門一開始就是開的。');
    const hit = new Set(findAttacks(level, state.pieces, state.open).flatMap((a) => a.hits));
    for (const p of state.pieces) {
      if (isHero(p.ch) && hit.has(p.id)) add('warning', `${HERO_NAMES[p.ch]}一開始就在怪物的攻擊範圍內，第一步之後還在裡面就會被擊殺。`);
    }
    if (state.won) add('warning', '一開始就已經通關了。');
    return issues;
  }

  return {
    GAME, MIN_SIZE, MAX_SIZE, MAX_MOVES, COLORS, COLOR_NAMES, HEROES, HERO_NAMES, DRAGONS, DIRS,
    isHero, isMonster, isSolid, isPlate, isDoor, widthOf, heightOf,
    createLevel, place, erase, setFence, edgeOf, hasFence, resize, parseLevel, start, findAttacks, move, encodeMove, replay, check,
  };
});
