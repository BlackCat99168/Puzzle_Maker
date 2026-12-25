/*
 * 搬運英雄規則引擎。沒有任何畫面相依，瀏覽器與 Node 都能使用。
 *
 * 關卡格式（JSON）：
 *   floor   每列一個字串，地面層： . 空地  * 終點  r y b p 壓力板  R Y B P 門  M 怪物門  ~ 水  o 鑽石底座
 *   objects 每列一個字串，物件層： . 無  # 牆壁  T 樹叢  c 水晶  d 鑽石  1 戰士  2 盜賊  3 法師  4 祭司  5 詩人  6 德魯伊
 *           g 哥布林  ^ v < > 火龍（符號就是面向）
 *           q e z x 鏡子，鏡面朝左上、右上、左下、右下（和鍵盤上的位置一樣）
 *           s 石塊  大寫字母（T 除外）是雷射發射器，每種顏色四個字母，依序朝上、右、下、左：
 *           紅 ABCD  綠 EFGH  黃 IJKL  青 MNOP  紫 QRSU  橘 VWXY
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
  const HEROES = { 1: 'warrior', 2: 'thief', 3: 'wizard', 4: 'priest', 5: 'bard', 6: 'druid' };
  const FIELD = 2; // 詩人的能量場往每個方向延伸幾格，2 就是 5x5
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const DRAGONS = { '^': 'up', v: 'down', '<': 'left', '>': 'right' };
  const MIRRORS = { q: ['left', 'up'], e: ['right', 'up'], z: ['left', 'down'], x: ['right', 'down'] }; // 鏡面看得到的兩個方向
  const FLOOR_CHARS = '.*rybpRYBPM~o';
  const LASER_COLORS = ['r', 'g', 'y', 'c', 'p', 'o'];
  const LASERS = Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSUVWXY'].map((ch, i) =>
    [ch, { color: LASER_COLORS[Math.floor(i / 4)], dir: ['up', 'right', 'down', 'left'][i % 4] }]));
  const OBJECT_CHARS = `.#Tcd123456g^v<>qezxs${Object.keys(LASERS).join('')}`;

  const isHero = (ch) => ch in HEROES;
  const isMonster = (ch) => ch === 'g' || ch in DRAGONS;
  const isMirror = (ch) => ch in MIRRORS;
  const isLaser = (ch) => ch in LASERS;
  /** 鏡子照不到、德魯伊變不了、也不受雷射影響的東西。 */
  const isOpaque = (ch) => ch === 's' || isLaser(ch);
  /** 雷射穿不過去的東西；它們也不會得到雷射的效果。 */
  const blocksLight = (ch) => isOpaque(ch) || ch === 'd';
  const isGem = (ch) => ch === 'c' || ch === 'd'; // 水晶和鑽石，差別只在鑽石能填滿底座，而且會擋住雷射
  const isSolid = (ch) => ch === '#' || ch === 'T';
  const isPlate = (ch) => COLORS.includes(ch);
  const isDoor = (ch) => ch === 'M' || COLORS.includes(ch.toLowerCase()) && !isPlate(ch);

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

  /** 在一格放上物件或地面，回傳新的關卡。牆壁、樹叢與水會佔滿整格；每位英雄只會有一個。 */
  function place(level, x, y, layer, ch) {
    let { floor, objects } = level;
    if (layer === 'objects') {
      if (isHero(ch)) objects = objects.map((row) => row.replace(ch, '.'));
      objects = setChar(objects, x, y, ch);
      if (isSolid(ch) || (ch !== '.' && floor[y][x] === '~')) floor = setChar(floor, x, y, '.');
    } else {
      floor = setChar(floor, x, y, ch);
      if (ch === '~' || (ch !== '.' && isSolid(objects[y][x]))) objects = setChar(objects, x, y, '.');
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
    if (floor.some((r, y) => [...r].some((c, x) => c === '~' && objects[y][x] !== '.'))) {
      throw new Error('水面上不能放東西。');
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
   * state = { pieces, open, filled, attacks, shielded, lost, won }
   *   pieces  會移動或變化的東西 { id, ch, form, x, y, alive, death }，id 不變，方便畫面做動畫
   *           分身的 ch 相同、id 不同；合併時只留下一個
   *           sunk 為 true 是沉在水裡的鏡子：alive 是 false，不影響水面上的一切，form 保留朝向。
   *           規則上它只反射同樣在水裡的東西；目前沒有東西會留在水裡，所以 reflections 不處理
   *           ch 是原本的身分，form 是現在的樣子；德魯伊會讓兩者不同，規則一律看 form
   *           death 是死因：'fire'、'goblin'、'door'、'water' 或 'smash'（被黃光裡的英雄打碎）
   *   open    各顏色的門與怪物門（m）是否開著；被紅光永久打開的門另外記成 'x,y': true
   *   filled  已經被填成地面的水 ['x,y']
   *   attacks 這一步打到目標的攻擊，格式見 findAttacks
   *   shielded 這一步得到護盾的英雄 [piece id]，見 findShields；下一步結算時會重新計算，不影響之後的發展
   *   lost    是否有英雄死亡
   */
  function start(level) {
    const pieces = [];
    level.objects.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch !== '.' && ch !== '#') pieces.push({ id: pieces.length, ch, form: ch, x, y, alive: true });
    }));
    const state = { pieces, open: openDoors(level, pieces), filled: [], attacks: [], shielded: [], lost: false, won: false };
    state.won = isWon(level, pieces);
    return state;
  }

  /** 建立位置索引，回傳「(x, y) 上活著的東西」的查詢函式。 */
  function locate(level, pieces) {
    const w = widthOf(level);
    const grid = new Array(w * heightOf(level)).fill(undefined);
    for (const p of pieces) if (p.alive) grid[p.y * w + p.x] = p;
    return (x, y) => (x >= 0 && x < w ? grid[y * w + x] : undefined);
  }

  /** 同色壓力板全部被壓住，該色的門才會打開；沒有壓力板的門永遠關著。怪物全部死亡時怪物門打開。 */
  function openDoors(level, pieces, at = locate(level, pieces)) {
    const plates = {};
    for (let y = 0; y < heightOf(level); y++) { // 每一步都會跑，後端重播時間有限，所以不展開字串
      const row = level.floor[y];
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch !== '.' && isPlate(ch)) plates[ch] = plates[ch] !== false && Boolean(at(x, y));
      }
    }
    const open = Object.fromEntries(COLORS.map((c) => [c, plates[c] === true]));
    open.m = !pieces.some((p) => p.alive && isMonster(p.form));
    return open;
  }

  /** 每個終點都要站著英雄，每位英雄和每個分身也都要站在終點上；變成水晶的英雄要先恢復原狀才算數。 */
  function isWon(level, pieces) {
    const heroes = pieces.filter((p) => isHero(p.ch));
    return heroes.length > 0 && heroes.every((p) => p.alive && p.form === p.ch && level.floor[p.y][p.x] === '*') &&
      heroes.length === countGoals(level); // 一格只站得下一位，所以數量相同就是全部站滿
  }

  const countGoals = (level) => level.floor.reduce((sum, row) => sum + row.split('*').length - 1, 0);

  function isShut(level, open, x, y) {
    const floor = level.floor[y][x];
    return isDoor(floor) && !open[floor.toLowerCase()] && !open[`${x},${y}`];
  }

  /** 被紅光永久打開的門，['x,y']。 */
  const unlockedDoors = (open) => Object.keys(open).filter((key) => key.includes(','));

  const dirOf = (dx, dy) => Object.keys(DIRS).find((dir) => DIRS[dir][0] === dx && DIRS[dir][1] === dy);

  /** 照鏡子之後的方向。鏡面朝右上與左下的斜線相同，左上與右下的相同。 */
  function turn(mirror, dir) {
    const [dx, dy] = DIRS[dir];
    return mirror === 'e' || mirror === 'z' ? dirOf(dy, dx) : dirOf(-dy, -dx);
  }

  /** 往 dir 前進的光線、火焰或魔法碰到鏡子後的新方向；碰到背面則回傳 null。 */
  function bounce(mirror, dir) {
    const [dx, dy] = DIRS[dir];
    return MIRRORS[mirror].includes(dirOf(-dx, -dy)) ? turn(mirror, dir) : null;
  }

  /**
   * 被鏡子反射後的面向。以鏡子朝向的對角線為軸翻轉，和位置從一邊換到另一邊是同一個翻轉，
   * 所以正對鏡子的，反射後仍正對鏡子。這和光線碰到鏡子後的行進方向剛好相反。
   */
  function reflectFacing(mirror, facing) {
    const [dx, dy] = DIRS[turn(mirror, facing)];
    return dirOf(-dx, -dy);
  }

  /** 還沒被填平的水。火焰和法師的魔法可以越過水面。 */
  const isWater = (level, filled, x, y) => level.floor[y]?.[x] === '~' && !filled.includes(`${x},${y}`);

  /**
   * 沒有護盾就不會自己走進去的水。沉著的鏡子不算，英雄走得上去：鏡子會碎掉，沒有護盾的英雄會淹死。
   * 走到之後能不能得到護盾，要等這一步的東西都就定位才知道，見 move。
   */
  const isDeep = (level, state, x, y) => isWater(level, state.filled, x, y) &&
    !state.pieces.some((p) => p.sunk && p.x === x && p.y === y);

  const isWall = (level, x, y) => level.objects[y][x] === '#';

  /** 牆壁、樹叢、關著的門與地圖外面都會擋住移動和法師的視線。at 是 locate 的查詢函式。 */
  function isBlocked(level, open, at, x, y) {
    if (y < 0 || x < 0 || y >= heightOf(level) || x >= widthOf(level)) return true;
    return isWall(level, x, y) || at(x, y)?.form === 'T' || isShut(level, open, x, y);
  }

  /**
   * 找出所有怪物此刻的攻擊：
   * [{ kind: 'fire' | 'goblin', cells: [[x, y, dir]], hits: [piece id], saved: [piece id] }]。
   * 火焰只殺死碰到的第一個英雄或怪物，會被水晶、牆壁、樹叢與關著的門擋住，但能穿過鐵柵欄。
   * 火焰碰到鏡面會轉彎，碰到鏡子背面就停住；繞一圈回來會燒到火龍自己。
   * 哥布林攻擊上下左右相鄰的英雄與怪物，隔著鐵柵欄打不到。
   * hits 會死；saved 是被打到但受祭司保護的英雄，也就是祭司自己和上下左右的隊友。
   */
  function findAttacks(level, pieces, open, at = locate(level, pieces)) {
    const attacks = [];
    const canDie = (p) => isHero(p.form) || isMonster(p.form);
    const isSafe = (p) => isHero(p.form) &&
      (p.form === '4' || Object.values(DIRS).some(([dx, dy]) => at(p.x + dx, p.y + dy)?.form === '4'));
    for (const p of pieces) {
      if (!p.alive || !isMonster(p.form) || isWall(level, p.x, p.y)) continue; // 牆裡的怪物打不到外面
      const dragon = p.form in DRAGONS;
      for (const dir of dragon ? [DRAGONS[p.form]] : Object.keys(DIRS)) {
        let heading = dir;
        const cells = [];
        const hits = [];
        const saved = [];
        let { x, y } = p;
        do {
          const [dx, dy] = DIRS[heading];
          if (!dragon && hasFence(level, edgeOf(level, x, y, dx, dy))) break;
          x += dx;
          y += dy;
          if (isBlocked(level, open, at, x, y)) break;
          const target = at(x, y);
          if (dragon && target && isMirror(target.form)) {
            heading = bounce(target.form, heading);
            if (!heading) break;
            continue;
          }
          if (target && !canDie(target)) break;
          cells.push([x, y, heading]);
          if (target) (isSafe(target) ? saved : hits).push(target.id);
        } while (dragon && !hits.length && !saved.length);
        if (dragon || hits.length || saved.length) attacks.push({ kind: dragon ? 'fire' : 'goblin', cells, hits, saved });
      }
    }
    return attacks;
  }

  /**
   * 哪些英雄有護盾，回傳 [piece id]。被打到但受祭司保護的英雄都有；只要有任何一個，所有祭司也都有，
   * 不管那位祭司有沒有被打到。站在祭司旁邊但沒有被打到的隊友沒有。變成水晶的祭司不算。
   */
  function findShields(pieces, attacks) {
    const saved = attacks.flatMap((a) => a.saved);
    if (!saved.length) return [];
    return [...new Set([...saved, ...pieces.filter((p) => p.alive && p.form === '4').map((p) => p.id)])];
  }

  // ---------- 雷射 ----------

  /** 有幾個鑽石底座，其中幾個放著鑽石。全部填滿雷射才會發光；沒有底座的關卡一直發光。 */
  function countBases(level, pieces, at = locate(level, pieces)) {
    let filled = 0;
    let total = 0;
    level.floor.forEach((row, y) => {
      for (let x = row.indexOf('o'); x >= 0; x = row.indexOf('o', x + 1)) {
        total++;
        if (at(x, y)?.form === 'd') filled++;
      }
    });
    return { filled, total };
  }

  /**
   * 所有發射器此刻的光線：[{ color, from: piece id, cells: [[x, y, dir]], path: [[x, y]] }]。
   * cells 是照得到的格子，由近到遠，dir 是光在那一格的行進方向；path 從發射器經過每面鏡子到終點，給畫面用。
   * 光線穿過牆壁、樹叢、水晶、英雄、怪物、鐵柵欄和水面，碰到鏡面轉彎；石塊、鑽石、發射器、鏡子背面、關著的門和地圖邊緣會擋住。
   * 光的路徑可以倒著走，所以繞一圈只會回到發射器，不會沒完沒了。
   * 還有鑽石底座空著時所有發射器都不發光，cells 是空的。
   */
  function findBeams(level, pieces, open, at = locate(level, pieces)) {
    const beams = [];
    const { filled, total } = countBases(level, pieces, at);
    for (const p of pieces) {
      if (!p.alive || !isLaser(p.form)) continue;
      const { color, dir } = LASERS[p.form];
      const cells = [];
      const path = [[p.x, p.y]];
      let heading = dir;
      let { x, y } = p;
      while (filled === total) {
        const nx = x + DIRS[heading][0];
        const ny = y + DIRS[heading][1];
        if (nx < 0 || ny < 0 || nx >= widthOf(level) || ny >= heightOf(level) || isShut(level, open, nx, ny)) break;
        const found = at(nx, ny);
        if (found && blocksLight(found.form)) break;
        const next = found && isMirror(found.form) ? bounce(found.form, heading) : heading;
        if (!next) break;
        x = nx;
        y = ny;
        heading = next;
        if (found && isMirror(found.form)) path.push([x, y]);
        else cells.push([x, y, heading]);
      }
      const end = path.at(-1);
      if (end[0] !== x || end[1] !== y) path.push([x, y]);
      beams.push({ color, from: p.id, cells, path });
    }
    return beams;
  }

  const NO_LIGHT = new Map();

  /**
   * 哪些東西被照到：piece id -> { 顏色: [{ dir, first, last }] }，first 和 last 是那道光的兩端 [x, y]。
   * 只有英雄、怪物和水晶會得到效果。
   */
  function findLight(level, pieces, open) {
    if (!pieces.some((p) => p.alive && isLaser(p.form))) return NO_LIGHT;
    const at = locate(level, pieces);
    const light = new Map();
    for (const { color, cells } of findBeams(level, pieces, open, at)) {
      for (const [x, y, dir] of cells) {
        const p = at(x, y);
        if (!p || !(isHero(p.form) || isMonster(p.form) || p.form === 'c')) continue;
        if (!light.has(p.id)) light.set(p.id, {});
        (light.get(p.id)[color] ||= []).push({ dir, first: cells[0], last: cells.at(-1) });
      }
    }
    return light;
  }

  /**
   * 一個東西往 dir 移動時會怎麼走：{ steps, to }。
   * 平常 steps 是 1；橘光是 2，直接跳過中間那格。
   * 紫光讓順著光或逆著光走的東西傳送到光的那一端，這時 steps 是 0。正前方緊鄰東西或已經在那一端，就照平常走。
   */
  function strideOf(light, at, p, dir) {
    const [dx, dy] = DIRS[dir];
    const lit = light.get(p.id);
    const ahead = lit?.p && at(p.x + dx, p.y + dy);
    if (lit?.p && (!ahead || ahead.form === 'T')) {
      for (const beam of lit.p) {
        const end = beam.dir === dir ? beam.last : beam.dir === dirOf(-dx, -dy) ? beam.first : null;
        if (end && (end[0] !== p.x || end[1] !== p.y)) return { steps: 0, to: [end[0], end[1]] };
      }
    }
    const steps = lit?.o ? 2 : 1;
    return { steps, to: [p.x + dx * steps, p.y + dy * steps] };
  }

  /** 不管有沒有別的東西，(x, y) 的地形是不是容得下 p。被綠光照到的東西可以進到牆裡。 */
  function fits(level, open, light, p, x, y) {
    if (y < 0 || x < 0 || y >= heightOf(level) || x >= widthOf(level) || isShut(level, open, x, y)) return false;
    return !isWall(level, x, y) || Boolean(light.get(p.id)?.g);
  }

  /** 在牆裡卻沒有綠光的東西會卡住：英雄不能行動，也沒有誰搬得動它，要等綠光再照到。 */
  const isStuck = (level, light, p) => isWall(level, p.x, p.y) && !light.get(p.id)?.g;

  /**
   * 英雄往前走，需要時推動前面的東西。回傳 piece id -> [x, y]，走不動就回傳 null。
   * 戰士推得動相連的整排；被青光照到的其他英雄只推得動一個。被推的東西至少和推它的走一樣遠，自己被照到也可能走得更遠。
   * 推不了東西的英雄可以用橘光跳過中間的東西，但落點要空著。
   */
  function push(level, state, light, at, hero, dir, refused) {
    const [dx, dy] = DIRS[dir];
    const limit = hero.form === '1' ? Infinity : light.get(hero.id)?.c ? 1 : 0;
    const target = new Map();
    const row = [{ p: hero, least: 1 }];
    for (const { p, least } of row) { // 迴圈中會繼續加入被推到的東西
      let { steps, to } = strideOf(light, at, p, dir);
      if (steps && steps < least) {
        steps = least;
        to = [p.x + dx * steps, p.y + dy * steps];
      }
      if (!fits(level, state.open, light, p, ...to)) return null;
      if (steps === 1 && hasFence(level, edgeOf(level, p.x, p.y, dx, dy))) return null;
      if (!steps && at(...to)) return null;
      for (let i = 1; i <= steps; i++) {
        const x = p.x + dx * i;
        const y = p.y + dy * i;
        const landing = i === steps;
        const found = at(x, y);
        if (!found || row.some((r) => r.p === found)) continue;
        const pushable = limit > 0 && found.form !== 'T' && found.form !== hero.form && !isStuck(level, light, found);
        if (!landing && (!pushable || isWall(level, x, y))) continue; // 跳過去
        if (!pushable || row.length > limit) return null;
        row.push({ p: found, least: steps });
      }
      target.set(p.id, to);
    }
    const [x, y] = target.get(hero.id);
    if (refused.has(hero.id) && isDeep(level, state, x, y)) return null;
    return new Set([...target.values()].map(String)).size === target.size ? target : null;
  }

  /** 正前方會被黃光裡的英雄打碎的東西：任何可以移動的東西，但不包含自己的分身。打碎優先於推、交換、變化和其他移動。 */
  function breakable(level, state, light, at, hero, dir) {
    const [dx, dy] = DIRS[dir];
    const found = light.get(hero.id)?.y && at(hero.x + dx, hero.y + dy);
    return found && found.form !== 'T' && found.form !== hero.form && fits(level, state.open, light, hero, found.x, found.y) &&
      !hasFence(level, edgeOf(level, hero.x, hero.y, dx, dy)) ? found : null;
  }

  /** 被紅光照到的英雄正前方有關著的門，就回傳它的 'x,y'。 */
  function doorAhead(level, state, light, hero, dir) {
    const [dx, dy] = DIRS[dir];
    const x = hero.x + dx;
    const y = hero.y + dy;
    return light.get(hero.id)?.r && level.floor[y]?.[x] && isShut(level, state.open, x, y) &&
      !hasFence(level, edgeOf(level, hero.x, hero.y, dx, dy)) ? `${x},${y}` : null;
  }

  // ---------- 行動 ----------

  /**
   * 一位英雄往一個方向行動時，各個物件會怎麼變。
   * 回傳 { target, bumped, smashed, unlocked }：target 是 piece id -> [x, y]，bumped 是被德魯伊撞到的東西，
   * smashed 是被打碎的東西，unlocked 是被紅光打開的門 'x,y'；沒有的就省略。
   * 同一位英雄的分身各走各的，不會互相推或拉。refused 是從地面走進水裡會得不到護盾的英雄 id，他們不走進去。
   * light 是這一步開始時的光，見 findLight。
   */
  function act(level, state, light, pieces, hero, dir, refused) {
    const [dx, dy] = DIRS[dir];
    const at = locate(level, pieces);
    const unlocked = doorAhead(level, state, light, hero, dir);
    if (unlocked) return { unlocked };
    const smashed = breakable(level, state, light, at, hero, dir);
    if (smashed) return { smashed };
    const fenced = (x, y) => hasFence(level, edgeOf(level, x, y, dx, dy)); // 從 (x, y) 往前的邊
    const front = at(hero.x + dx, hero.y + dy);
    const reachable = front && !fenced(hero.x, hero.y) && fits(level, state.open, light, hero, front.x, front.y);
    const strong = light.get(hero.id)?.c && reachable && front.form !== 'T'; // 青光裡，緊鄰的東西改用推的

    if (hero.form === '3' && !strong && !isWall(level, hero.x, hero.y)) {
      // 法師：和前方直線上第一個物件交換；前方沒有物件就走一步。
      // 魔法可以穿越鐵柵欄，走路不行。魔法碰到鏡面會轉彎，碰到鏡子背面就和鏡子交換。
      let { x, y } = hero;
      let heading = dir;
      let found;
      while (heading && !found) {
        x += DIRS[heading][0];
        y += DIRS[heading][1];
        if (isBlocked(level, state.open, at, x, y)) break;
        found = at(x, y);
        const next = found && isMirror(found.form) && bounce(found.form, heading);
        if (next) { heading = next; found = undefined; }
      }
      if (found) return found === hero ? {} : { target: new Map([[hero.id, [x, y]], [found.id, [hero.x, hero.y]]]) };
    }
    if (hero.form === '6' && !strong && reachable && !isMirror(front.form) && !isOpaque(front.form)) {
      // 德魯伊：撞到東西時自己不動，把它變成水晶，再撞一次恢復原狀。普通水晶和鑽石則會變成樹叢。
      // 鏡子、石塊和發射器不是活物，不會變，只會擋路。
      return { bumped: front };
    }
    const target = push(level, state, light, at, hero, dir, refused);
    if (!target) return {};
    if (hero.form === '2') { // 盜賊：正後方的東西和他走一樣遠；他傳送時，則補到他原本的位置
      const behind = at(hero.x - dx, hero.y - dy);
      const steps = strideOf(light, at, hero, dir).steps || 1;
      if (behind && behind.form !== 'T' && behind.form !== '2' && !isStuck(level, light, behind) && !target.has(behind.id) && !fenced(behind.x, behind.y)) {
        const to = [behind.x + dx * steps, behind.y + dy * steps];
        const taken = at(...to);
        const free = (!taken || target.has(taken.id)) && ![...target.values()].some(([x, y]) => x === to[0] && y === to[1]);
        if (free && fits(level, state.open, light, behind, ...to)) target.set(behind.id, to);
      }
    }
    return { target };
  }

  /**
   * 詩人：能量場內的東西各自跟著走一格，被擋住的留在原地；被橘光或紫光照到的東西照那道光的方式走。
   * 詩人自己走不動時，能量場沒有作用。
   * 有分身時所有能量場同時作用，在重疊處的東西也只走一格；分身靠自己走，不會被別的能量場帶動。
   */
  function dance(level, state, light, bards, dir, refused) {
    const [dx, dy] = DIRS[dir];
    const at = locate(level, state.pieces);
    let leaders = bards.filter((p) => !(refused.has(p.id) && isDeep(level, state, ...strideOf(light, at, p, dir).to)));
    for (;;) {
      const target = new Map();
      const claimed = new Set();
      const inField = state.pieces.filter((p) => p.alive && p.form !== 'T' && (p.form !== '5' || leaders.includes(p)) && !isStuck(level, light, p) &&
        leaders.some((b) => Math.abs(p.x - b.x) <= FIELD && Math.abs(p.y - b.y) <= FIELD));
      inField.sort((a, b) => (b.x - a.x) * dx + (b.y - a.y) * dy); // 前面的先走，後面的才知道有沒有空位
      for (const p of inField) {
        const { steps, to } = strideOf(light, at, p, dir);
        if (!fits(level, state.open, light, p, ...to) || claimed.has(String(to))) continue;
        if (steps === 1 && hasFence(level, edgeOf(level, p.x, p.y, dx, dy))) continue;
        const there = at(...to);
        if (there && !target.has(there.id)) continue;
        target.set(p.id, to);
        claimed.add(String(to));
      }
      const walking = leaders.filter((b) => target.has(b.id));
      if (walking.length === leaders.length) return target;
      leaders = walking;
    }
  }

  /**
   * 英雄往一個方向行動，同一位英雄的分身會一起動。回傳新的狀態；如果什麼都沒動就回傳 null。
   * 先讓大家都走走看；有人從地面走進水裡卻得不到護盾，也沒有紫光，就讓他不走進去，再重來一次。
   * 已經浮在水上的不攔，走到浮不起來的地方就會淹死。
   */
  function move(level, state, heroChar, dir) {
    if (state.won || state.lost) return null;
    const light = findLight(level, state.pieces, state.open);
    const refused = new Set();
    const isAfloat = (p) => isWater(level, state.filled, p.x, p.y);
    for (;;) {
      const { pieces, unlocked } = arrange(level, state, light, heroChar, dir, refused);
      if (pieces === state.pieces && !unlocked.length) return null;
      const drowning = pieces.filter((p, i) => p.form === heroChar && p.alive && !refused.has(p.id) && !isAfloat(state.pieces[i]) &&
        (p.x !== state.pieces[i].x || p.y !== state.pieces[i].y) && isDeep(level, state, p.x, p.y));
      const shielded = drowning.length ? findShields(pieces, findAttacks(level, pieces, state.open)) : [];
      const lit = drowning.length ? findLight(level, pieces, state.open) : NO_LIGHT;
      const more = drowning.filter((p) => !shielded.includes(p.id) && !lit.get(p.id)?.p);
      if (!more.length) return settle(level, state, pieces, unlocked);
      for (const p of more) refused.add(p.id);
    }
  }

  /**
   * 英雄行動後，怪物攻擊之前的 { pieces, unlocked }：所有東西的位置，和這一步被紅光打開的門。
   * 沒有東西改變時，pieces 就是原本的那一個。
   */
  function arrange(level, state, light, heroChar, dir, refused) {
    const [dx, dy] = DIRS[dir];
    const twins = state.pieces.filter((p) => p.form === heroChar && p.alive && !isStuck(level, light, p));
    twins.sort((a, b) => (b.x - a.x) * dx + (b.y - a.y) * dy); // 前面的先走，才會讓出空位
    let { pieces } = state;
    const doors = [];
    const apply = ({ target, bumped, smashed, unlocked }) => {
      if (unlocked) doors.push(unlocked);
      if (!target?.size && !bumped && !smashed) return;
      pieces = pieces.map((p) => {
        if (p === bumped) return { ...p, form: p.form !== p.ch ? p.ch : isGem(p.ch) ? 'T' : 'c' };
        if (p === smashed) return { ...p, alive: false, death: 'smash' };
        const to = target?.get(p.id);
        return to ? { ...p, x: to[0], y: to[1] } : p;
      });
    };
    if (heroChar === '5') {
      const leaders = []; // 撞開門或打碎東西的詩人自己不動，能量場也就沒有作用
      for (const bard of twins) {
        const unlocked = doorAhead(level, state, light, bard, dir);
        const smashed = !unlocked && breakable(level, state, light, locate(level, pieces), bard, dir);
        if (unlocked || smashed) apply({ unlocked, smashed });
        else leaders.push(bard);
      }
      apply({ target: dance(level, { ...state, pieces }, light, leaders, dir, refused) });
    } else {
      for (const { id } of twins) {
        const hero = pieces.find((p) => p.id === id);
        if (hero.form !== heroChar) continue; // 剛被後面的分身變成水晶
        apply(act(level, state, light, pieces, hero, dir, refused));
      }
    }
    return { pieces, unlocked: doors };
  }

  /** 東西都就定位之後，結算這一步：怪物攻擊、落水、門。unlocked 是這一步被紅光打開的門。 */
  function settle(level, state, moved, unlocked = []) {
    // 1. 移動完，所有怪物同時攻擊，所以互相打得到的怪物會同歸於盡。這時門還是移動前的狀態。
    const movedAt = locate(level, moved);
    const attacks = findAttacks(level, moved, state.open, movedAt).filter((a) => a.hits.length || a.saved.length);
    const death = new Map(attacks.flatMap((a) => a.hits.map((id) => [id, a.kind])));
    const fought = !death.size ? moved
      : moved.map((p) => (death.has(p.id) ? { ...p, alive: false, death: death.get(p.id) } : p));
    // 2. 有護盾的英雄和被紫光照到的東西浮在水面上，其他東西都會沉下去：水晶、鑽石和石塊把水填成地面；
    //    英雄和怪物淹死，鏡子沉在水裡，發射器熄滅消失，水都還在。
    //    落在沉著的鏡子上時，那面鏡子會碎掉。
    const shielded = findShields(fought, attacks);
    let { filled } = state;
    const light = findLight(level, moved, state.open);
    const sinks = (p) => p.alive && !shielded.includes(p.id) && isWater(level, state.filled, p.x, p.y) && !light.get(p.id)?.p;
    const splashes = new Set(fought.filter(sinks).map((p) => `${p.x},${p.y}`));
    const settled = !splashes.size ? fought : fought.map((p) => {
      const cell = `${p.x},${p.y}`;
      if (p.sunk && splashes.has(cell)) return { ...p, sunk: false };
      if (!sinks(p)) return p;
      if (isGem(p.form) || p.form === 's') filled = [...filled, cell];
      return { ...p, alive: false, death: 'water', ...(isMirror(p.form) && { sunk: true }) };
    });
    // 3. 再更新門；門關上時，格子裡的東西都會被壓壞。
    const forced = Object.fromEntries([...unlockedDoors(state.open), ...unlocked].map((cell) => [cell, true]));
    const doors = { ...openDoors(level, settled, settled === moved ? movedAt : undefined), ...forced };
    const crushed = settled.some((p) => p.alive && isShut(level, doors, p.x, p.y));
    const pieces = !crushed ? settled : settled.map((p) => (p.alive && isShut(level, doors, p.x, p.y) ? { ...p, alive: false, death: 'door' } : p));
    const open = crushed ? { ...openDoors(level, pieces), ...forced } : doors; // 最後一隻怪物可能是被門壓死的
    const lost = pieces.some((p) => isHero(p.ch) && !p.alive);
    return { pieces, open, filled, attacks, shielded, lost, won: isWon(level, pieces) };
  }

  // ---------- 鏡子 ----------

  /**
   * 找出此刻按下「互動」時，鏡子會把哪些東西反射到哪裡：
   * [{ from: piece id, piece, path: [[x, y]], blocked }]。
   * piece 是反射後的樣子與位置（火龍會轉向）；path 從原位經過鏡子到落點，每個轉折一個點。
   *
   * 每面鏡子只反射離它最近的一個東西：距離是 L，就從另一個方向送出去，走滿 L 格。途中碰到其他鏡面會
   * 轉彎，各段加起來仍是 L 格。牆壁、樹叢、關著的門、鏡子背面和別的東西都會擋住，就算那個東西這次也會
   * 被反射走；鐵柵欄不會。石塊和雷射發射器不會被反射，對鏡子來說等同牆壁。兩邊等距各有一個東西時，彼此擋住。
   * 有不同的東西要落在同一格，也算被擋住。
   */
  function reflections(level, state) {
    const at = locate(level, state.pieces);
    const wall = (x, y) => isBlocked(level, state.open, at, x, y);
    const images = [];
    for (const mirror of state.pieces) {
      if (!mirror.alive || !isMirror(mirror.form)) continue;
      const views = MIRRORS[mirror.form].flatMap((arm) => {
        const [ax, ay] = DIRS[arm];
        let length = 1;
        while (!wall(mirror.x + ax * length, mirror.y + ay * length) && !at(mirror.x + ax * length, mirror.y + ay * length)) length++;
        const seen = !wall(mirror.x + ax * length, mirror.y + ay * length) && at(mirror.x + ax * length, mirror.y + ay * length);
        return seen && !isMirror(seen.form) && !isOpaque(seen.form) ? [{ seen, length, heading: dirOf(-ax, -ay) }] : [];
      });
      const nearest = Math.min(...views.map((v) => v.length));
      for (const { seen, length, heading: inward } of views.filter((v) => v.length === nearest)) {
        let { ch, form } = seen;
        let heading = inward;
        const bend = (by, next) => { // 每照過一面鏡子，火龍的面向就翻轉一次
          const flip = (c) => (c in DRAGONS ? Object.keys(DRAGONS).find((d) => DRAGONS[d] === reflectFacing(by, DRAGONS[c])) : c);
          ch = flip(ch);
          form = flip(form);
          heading = next;
        };
        let { x, y } = mirror;
        const path = [[seen.x, seen.y], [x, y]];
        let blocked = false;
        bend(mirror.form, turn(mirror.form, heading));
        for (let left = length; left > 0 && !blocked; left--) {
          x += DIRS[heading][0];
          y += DIRS[heading][1];
          const other = wall(x, y) ? undefined : at(x, y);
          if (wall(x, y)) blocked = true;
          else if (other && isMirror(other.form)) {
            const next = bounce(other.form, heading);
            if (!next || left === 1) blocked = true;
            else {
              path.push([x, y]);
              bend(other.form, next);
            }
          } else if (other && other !== seen) blocked = true;
        }
        path.push([x, y]);
        images.push({ from: seen.id, piece: { ...seen, ch, form, x, y }, path, blocked });
      }
    }
    const same = (a, b) => a.ch === b.ch && a.form === b.form;
    const collides = ({ piece: p }) => images.some(({ piece: q }) => q.x === p.x && q.y === p.y && !same(p, q));
    return images.map((i) => ({ ...i, blocked: i.blocked || collides(i) }));
  }

  /**
   * 互動：所有鏡子同時反射，之後和走一步一樣結算。只要有一個被擋住就全部無效，回傳 null。
   * 同一個東西被反射到兩個地方就變成兩個，相同的東西落在同一格就合併。
   */
  function interact(level, state, images = reflections(level, state)) {
    if (state.won || state.lost || !images.length || images.some((i) => i.blocked)) return null;
    let nextId = Math.max(...state.pieces.map((p) => p.id)) + 1;
    const taken = new Set();
    const pieces = state.pieces.flatMap((p) => {
      const mine = images.filter((i) => i.from === p.id);
      if (!mine.length) return [p];
      const copies = [];
      for (const { piece } of mine) {
        const cell = `${piece.x},${piece.y}`;
        if (taken.has(cell)) continue;
        taken.add(cell);
        copies.push(copies.length ? { ...piece, id: nextId++ } : piece);
      }
      return copies;
    });
    return settle(level, state, pieces);
  }

  // ---------- 通關紀錄 ----------

  const MOVE_DIRS = Object.fromEntries(Object.keys(DIRS).map((dir) => [dir[0], dir])); // u d l r

  const INTERACT = '0i'; // 「互動」不屬於任何英雄，同樣用兩個字

  /** 一步寫成「英雄＋方向」兩個字，例如戰士往上是 1u；整場紀錄就是把它們接起來。 */
  const encodeMove = (heroChar, dir) => heroChar + dir[0];

  /** 從頭重播通關紀錄，回傳最後的狀態；紀錄格式不對或有走不動的一步就回傳 null。 */
  function replay(level, moves) {
    if (!isRecord(moves)) return null;
    let state = start(level);
    for (let i = 0; state && i < moves.length; i += 2) state = step(level, state, moves, i);
    return state;
  }

  const isRecord = (moves) => typeof moves === 'string' && moves.length <= MAX_MOVES * 2 && /^(?:[1-6][udlr]|0i)*$/.test(moves);
  const step = (level, state, moves, i) => (moves[i] === '0' ? interact(level, state) : move(level, state, moves[i], MOVE_DIRS[moves[i + 1]]));

  /** 通關紀錄能不能當作證明：可以就回傳 null，不行就說明卡在哪一步。 */
  function checkProof(level, moves) {
    if (!isRecord(moves)) return `通關步驟的格式不對：每一步是兩個字，例如 1u，最多 ${MAX_MOVES} 步。`;
    let state = start(level);
    if (state.won) return '這個關卡一開始就已經通關了。';
    for (let i = 0; i < moves.length; i += 2) {
      const at = `第 ${i / 2 + 1} 步（${moves.slice(i, i + 2)}）`;
      if (state.won) return `通關驗證失敗：${at}之前就已經通關了，請刪掉多餘的步驟。`;
      state = step(level, state, moves, i);
      if (!state) return `通關驗證失敗：${at}走不動。`;
      if (state.lost) return `通關驗證失敗：${at}之後有英雄死亡。`;
    }
    return state.won ? null : '通關驗證失敗：走完所有步驟還沒有通關。';
  }

  // ---------- 設計檢查 ----------

  const HERO_NAMES = { 1: '戰士', 2: '盜賊', 3: '法師', 4: '祭司', 5: '詩人', 6: '德魯伊' };
  const COLOR_NAMES = { r: '紅', y: '黃', b: '藍', p: '紫' };
  const LASER_NAMES = { r: '紅', g: '綠', y: '黃', c: '青', p: '紫', o: '橘' };

  /** 回傳 [{ level: 'error' | 'warning', text }]。error 代表無法試玩。 */
  function check(level) {
    const issues = [];
    const add = (severity, text) => issues.push({ level: severity, text });
    const state = start(level);
    const floor = level.floor.join('');
    const heroes = state.pieces.filter((p) => isHero(p.ch)).length;
    const goals = countGoals(level);
    if (!heroes) add('error', '還沒有放置英雄。');
    if (state.pieces.some((p) => isShut(level, state.open, p.x, p.y))) {
      add('error', '有東西一開始就卡在關著的門裡。');
    }
    if (goals < heroes) add('warning', `有 ${heroes} 位英雄，但只有 ${goals} 個終點，無法通關。`);
    const mirrors = state.pieces.some((p) => isMirror(p.ch)); // 有鏡子就可能複製出更多英雄和鑽石
    if (heroes && goals > heroes && !mirrors) {
      add('warning', `有 ${goals} 個終點，但只有 ${heroes} 位英雄，無法站滿，不能通關。`);
    }
    const red = state.pieces.some((p) => LASERS[p.ch]?.color === 'r'); // 紅光撞得開沒有壓力板的門
    for (const c of COLORS) {
      const plate = floor.includes(c);
      const door = floor.includes(c.toUpperCase());
      if (door && !plate && !red) add('warning', `${COLOR_NAMES[c]}門沒有對應的壓力板，永遠不會打開。`);
      if (plate && !door) add('warning', `${COLOR_NAMES[c]}壓力板沒有對應的門。`);
    }
    const bases = countBases(level, state.pieces).total;
    const diamonds = state.pieces.filter((p) => p.ch === 'd').length;
    if (bases && !state.pieces.some((p) => isLaser(p.ch))) add('warning', '有鑽石底座，但沒有雷射可以啟動。');
    else if (bases > diamonds && !mirrors) add('warning', `有 ${bases} 個鑽石底座，但只有 ${diamonds} 顆鑽石，雷射不會啟動。`);
    if (floor.includes('M') && state.open.m) add('warning', '場上沒有怪物，怪物門一開始就是開的。');
    const hit = new Set(findAttacks(level, state.pieces, state.open).flatMap((a) => a.hits));
    for (const p of state.pieces) {
      if (isHero(p.ch) && hit.has(p.id)) add('warning', `${HERO_NAMES[p.ch]}一開始就在怪物的攻擊範圍內，第一步之後還在裡面就會被擊殺。`);
    }
    if (state.won) add('warning', '一開始就已經通關了。');
    return issues;
  }

  return {
    GAME, MIN_SIZE, MAX_SIZE, MAX_MOVES, FIELD, COLORS, COLOR_NAMES, HEROES, HERO_NAMES, DRAGONS, MIRRORS, LASERS, LASER_COLORS, LASER_NAMES, DIRS, INTERACT,
    isHero, isMonster, isMirror, isLaser, isSolid, isPlate, isDoor, widthOf, heightOf,
    createLevel, place, erase, setFence, edgeOf, hasFence, resize, parseLevel, start, isWater, isShut, unlockedDoors, findAttacks, countBases, findBeams, move, reflections, interact, encodeMove, replay, checkProof, check,
  };
});
