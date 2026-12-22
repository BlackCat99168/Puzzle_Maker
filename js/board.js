/* 棋盤繪圖：設計與試玩共用同一套 SVG 圖案。每格 100 x 100。 */
(function (root) {
  'use strict';
  const E = root.HaulingEngine;
  const NS = 'http://www.w3.org/2000/svg';

  // 每種顏色另外配一個形狀，不靠顏色也能分辨。
  const COLOR = {
    r: { fill: '#e5533d', dark: '#8f2a1c', mark: '<circle cx="50" cy="50" r="13"/>' },
    y: { fill: '#f2c230', dark: '#8a6608', mark: '<path d="M50 35 66 63H34z"/>' },
    b: { fill: '#3f8fe0', dark: '#1b4c85', mark: '<path d="M38 38h24v24H38z"/>' },
    p: { fill: '#a968dc', dark: '#5b2b85', mark: '<path d="M50 33 67 50 50 67 33 50z"/>' },
  };

  const shadow = '<ellipse cx="50" cy="88" rx="30" ry="7" fill="#000" opacity=".25"/>';
  const face = (y) => `<circle cx="50" cy="${y}" r="17" fill="#f3c9a0"/>
    <path d="M50 ${y - 17}a17 17 0 0 1 0 34c7-8 7-26 0-34z" fill="#d99f72" opacity=".55"/>
    <circle cx="45" cy="${y + 1}" r="2.6" fill="#2b1a12"/><circle cx="58" cy="${y + 1}" r="2.6" fill="#2b1a12"/>`;

  const OBJECT = {
    '#': `<path d="M0 0h100v100H0z" fill="#4d565c"/><path d="M0 0h100v74H0z" fill="#7b868c"/>
      <path d="M0 0h100v7H0z" fill="#98a3a8"/>
      <path d="M0 38h100M34 7v31M72 38v36" stroke="#5d676d" stroke-width="4"/>
      <path d="M0 87h100M52 74v13M22 87v13M80 87v13" stroke="#394146" stroke-width="4"/>`,
    T: `${shadow}<path d="M45 62h10v26H45z" fill="#6b4226"/>
      <circle cx="29" cy="59" r="22" fill="#2c7a45"/><circle cx="71" cy="59" r="22" fill="#205f36"/>
      <circle cx="50" cy="37" r="27" fill="#3a9656"/>
      <path d="M50 10a27 27 0 0 1 14 50c5-16 0-36-14-50z" fill="#205f36" opacity=".55"/>
      <circle cx="40" cy="29" r="6" fill="#6cc282"/><circle cx="24" cy="52" r="5" fill="#53ad6c"/>`,
    c: `${shadow}<path d="M50 9 78 33 70 82H30L22 33z" fill="#48c7cf"/>
      <path d="M50 9 78 33 58 40z" fill="#8be6e6"/><path d="M50 9 22 33l36 7z" fill="#d3fbf6"/>
      <path d="M78 33 70 82H54l4-42z" fill="#1f8b9b"/><path d="M22 33l36 7-4 42H30z" fill="#58d3d8"/>
      <path d="M31 44l5 27" stroke="#e8fffc" stroke-width="4" stroke-linecap="round"/>`,
    1: `${shadow}<path d="M24 86c0-26 8-37 26-37s26 11 26 37z" fill="#d23c30"/>
      <path d="M56 50c14 3 20 14 20 36H60c3-14 2-26-4-36z" fill="#8e211b"/>
      ${face(38)}
      <path d="M31 36c0-30 38-30 38 0l-8-4H39z" fill="#b9c2c8"/><path d="M52 14c12 1 17 9 17 22l-8-4c0-8-3-14-9-18z" fill="#7f8b93"/>
      <path d="M32 27C19 26 17 16 19 8c4 7 9 9 16 10zM68 27c13-1 15-11 13-19-4 7-9 9-16 10z" fill="#f4ead2"/>
      <circle cx="28" cy="68" r="14" fill="#e9b949"/><circle cx="28" cy="68" r="9" fill="#a83327"/><circle cx="28" cy="68" r="3.5" fill="#e9b949"/>`,
    2: `${shadow}<path d="M28 86c0-24 7-36 22-36s22 12 22 36z" fill="#3f9d4f"/>
      <path d="M55 51c12 4 17 15 17 35H59c3-14 2-26-4-35z" fill="#1f6430"/>
      <path d="M50 8c20 4 26 22 21 46H29C24 30 32 14 50 8z" fill="#4cb45e"/>
      <path d="M50 8c20 4 26 22 21 46h-9c4-20 1-36-12-46z" fill="#237238"/>
      ${face(42)}<path d="M33 45h34l-5 13H38z" fill="#1f5a2d"/>
      <path d="M31 70h38" stroke="#7a4a22" stroke-width="5"/>
      <path d="M76 48l4 4-13 20-5-4z" fill="#dfe7ea"/><path d="M59 64l11 9" stroke="#e9b949" stroke-width="4" stroke-linecap="round"/>`,
    3: `${shadow}<path d="M80 22v64" stroke="#7a4a22" stroke-width="5" stroke-linecap="round"/><circle cx="80" cy="19" r="8" fill="#ffe08a"/>
      <path d="M26 86c2-26 9-36 24-36s22 10 24 36z" fill="#7a48c4"/>
      <path d="M55 51c12 3 17 13 19 35H60c3-14 2-26-5-35z" fill="#482479"/>
      ${face(42)}<path d="M36 48c2 22 26 22 28 0-6 5-22 5-28 0z" fill="#f2efe8"/>
      <path d="M22 33c14-7 42-7 56 0-14 6-42 6-56 0z" fill="#5a2fa0"/><path d="M33 30 56 3l11 27c-10-4-24-4-34 0z" fill="#8c59d8"/>
      <path d="M56 3l11 27c-4-2-8-2-12-3z" fill="#482479"/><path d="M47 16l2 4 4 1-3 3 1 4-4-2-4 2 1-4-3-3 4-1z" fill="#ffe08a"/>`,
  };

  const goal = `<rect x="7" y="7" width="86" height="86" rx="12" fill="#f7f3d6" opacity=".9"/>
    <rect x="14" y="14" width="72" height="72" rx="8" fill="none" stroke="#d39b1d" stroke-width="4"/>
    <path d="M50 21 57 43 79 50 57 57 50 79 43 57 21 50 43 43z" fill="#e7a91f"/><path d="M50 21v58L43 57 21 50l22-7z" fill="#ffd969"/>`;

  function floorArt(ch, down) {
    if (ch === '.') return '';
    if (ch === '*') return goal;
    const c = COLOR[ch.toLowerCase()];
    const mark = `<g fill="${c.dark}">${c.mark}</g>`;
    if (E.isPlate(ch)) {
      return `<rect x="13" y="15" width="74" height="74" rx="15" fill="${c.dark}"/>
        <rect x="13" y="${down ? 14 : 8}" width="74" height="72" rx="15" fill="${c.fill}"/>
        <g transform="translate(0 ${down ? 0 : -6})">${mark}</g>`;
    }
    if (down) { // 開著的門：只剩四角的門柱
      return `<rect x="5" y="5" width="90" height="90" fill="${c.fill}" opacity=".18"/>
        <path d="M4 26V4h22M74 4h22v22M96 74v22H74M26 96H4V74" fill="none" stroke="${c.fill}" stroke-width="9"/>`;
    }
    return `<rect x="3" y="3" width="94" height="94" rx="6" fill="${c.dark}"/>
      <path d="M12 9h14v82H12zM32 9h14v82H32zM54 9h14v82H54zM74 9h14v82H74z" fill="${c.fill}"/>
      <path d="M3 20h94v9H3zM3 71h94v9H3z" fill="${c.dark}"/><circle cx="50" cy="50" r="25" fill="${c.dark}"/>
      <g fill="${c.fill}">${c.mark}</g>`;
  }

  /** 鐵柵欄：沿著邊的粗虛線，外框較深，放在淺色地板或牆上都看得清楚。 */
  function fenceArt({ kind, x, y }) {
    const [x1, y1] = kind === 'v' ? [(x + 1) * 100, y * 100] : [x * 100, (y + 1) * 100];
    const turn = kind === 'v' ? ' rotate(90)' : '';
    return `<g transform="translate(${x1} ${y1})${turn}">${[5, 38, 71].map((at) =>
      `<rect x="${at}" y="-9" width="24" height="18" rx="4" fill="#1d2529"/><rect x="${at + 4}" y="-5" width="16" height="5" rx="2" fill="#9fb0b8"/>`).join('')}</g>`;
  }

  const FENCE_ICON = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M4 8h92v84H4z" fill="#dfe9e6"/>${
    fenceArt({ kind: 'h', x: 0, y: -0.5 })}</svg>`;

  /** 工具列等處用的小圖示。 */
  function icon(layer, ch) {
    const art = layer === 'objects' ? OBJECT[ch] : floorArt(ch, false);
    return `<svg viewBox="0 0 100 100" aria-hidden="true">${art}</svg>`;
  }

  /**
   * 把關卡畫進 svg。state 是引擎的狀態；活著的物件用 transform 定位，
   * 重複呼叫時會沿用同一個節點，所以位置改變會有動畫。
   */
  function draw(svg, level, state, options = {}) {
    const w = E.widthOf(level);
    const h = E.heightOf(level);
    svg.setAttribute('viewBox', `0 0 ${w * 100} ${h * 100}`);
    svg.style.setProperty('--w', w);
    svg.style.setProperty('--h', h);
    if (!svg.querySelector('.ground')) {
      svg.innerHTML = '<g class="ground"></g><g class="fences"></g><g class="pieces"></g><g class="overlay"></g>';
    }
    let ground = '';
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const f = level.floor[y][x];
        const o = level.objects[y][x];
        const pressed = E.isPlate(f) && state.pieces.some((p) => p.alive && p.x === x && p.y === y);
        const down = pressed || (E.isDoor(f) && state.open[f.toLowerCase()]);
        ground += `<g transform="translate(${x * 100} ${y * 100})"><rect class="tile${(x + y) % 2 ? ' odd' : ''}" width="100" height="100"/>${
          floorArt(f, down)}${E.isSolid(o) ? OBJECT[o] : ''}</g>`;
      }
    }
    svg.querySelector('.ground').innerHTML = ground;

    svg.querySelector('.fences').innerHTML = ['v', 'h'].flatMap((kind) => level.fences[kind].flatMap((row, y) =>
      [...row].map((ch, x) => (ch === 'x' ? fenceArt({ kind, x, y }) : '')))).join('');

    const layer = svg.querySelector('.pieces');
    const old = new Map([...layer.children].map((n) => [n.dataset.key, n]));
    for (const p of state.pieces) {
      const key = `${p.id}${p.ch}`;
      let node = old.get(key);
      old.delete(key);
      if (!node) {
        node = document.createElementNS(NS, 'g');
        node.dataset.key = key;
        node.innerHTML = OBJECT[p.ch];
        layer.append(node);
      }
      node.setAttribute('class', `piece${p.ch === options.active ? ' active' : ''}${p.alive ? '' : ' gone'}`);
      node.style.transform = `translate(${p.x * 100}px, ${p.y * 100}px)`;
    }
    for (const node of old.values()) node.remove();
  }

  /** 指標座標換成格子座標；在棋盤外回傳 null。 */
  function cellAt(svg, level, event) {
    const box = svg.getBoundingClientRect();
    const x = Math.floor(((event.clientX - box.left) / box.width) * E.widthOf(level));
    const y = Math.floor(((event.clientY - box.top) / box.height) * E.heightOf(level));
    return x >= 0 && y >= 0 && x < E.widthOf(level) && y < E.heightOf(level) ? { x, y } : null;
  }

  /** 離指標最近的內部邊與距離（以格為單位）；在棋盤外或沒有內部邊時回傳 null。 */
  function edgeNear(svg, level, event) {
    const cell = cellAt(svg, level, event);
    if (!cell) return null;
    const box = svg.getBoundingClientRect();
    const fx = ((event.clientX - box.left) / box.width) * E.widthOf(level) - cell.x;
    const fy = ((event.clientY - box.top) / box.height) * E.heightOf(level) - cell.y;
    const near = [[fx, -1, 0], [1 - fx, 1, 0], [fy, 0, -1], [1 - fy, 0, 1]]
      .map(([distance, dx, dy]) => ({ distance, edge: E.edgeOf(level, cell.x, cell.y, dx, dy) }))
      .filter((n) => n.edge)
      .sort((a, b) => a.distance - b.distance);
    return near[0] || null;
  }

  root.HaulingBoard = { COLOR, FENCE_ICON, draw, icon, cellAt, edgeNear };
})(self);
