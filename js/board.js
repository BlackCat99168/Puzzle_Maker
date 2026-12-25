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

  // 鑽石：上寬下尖的切面，和直立的水晶一眼就能分辨
  const gem = `<path d="M28 20h44l20 23-42 45L8 43z" fill="#f6fbff"/>
    <path d="M28 20 8 43h23zM50 20 31 43h38z" fill="#cfe3ff"/><path d="M72 20l20 23H69z" fill="#a9c6f7"/>
    <path d="M31 43h38L50 88z" fill="#e3efff"/><path d="M69 43h23L50 88z" fill="#8fb0ee"/>
    <path d="M28 20h44l20 23-42 45L8 43zM8 43h84M31 43l19 45 19-45M28 20l3 23 19-23 19 23 3-23" fill="none" stroke="#3d5fae" stroke-width="3.500" stroke-linejoin="round"/>
    <path d="M22 37l8-10" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`;
  OBJECT.d = `${shadow}${gem}`;

  OBJECT[4] = `${shadow}<path d="M80 20v66" stroke="#b98a2c" stroke-width="5" stroke-linecap="round"/>
    <circle cx="80" cy="18" r="9" fill="#ffe08a" stroke="#b98a2c" stroke-width="3"/>
    <path d="M25 87c1-26 9-37 25-37s24 11 25 37z" fill="#fbf7ea"/><path d="M56 51c12 4 18 14 19 36H60c3-14 2-26-4-36z" fill="#cfc4a6"/>
    <path d="M45 52h10v35H45z" fill="#e3b341"/><path d="M36 64h28v7H36z" fill="#e3b341"/>
    <path d="M27 58c-4-32 6-48 23-48s27 16 23 48z" fill="#fbf7ea"/><path d="M53 10c15 2 24 18 20 48h-8c5-20 1-40-12-48z" fill="#cfc4a6"/>
    ${face(38)}<path d="M33 29c4-10 30-10 34 0-10-4-24-4-34 0z" fill="#e3b341"/>`;
  OBJECT[5] = `${shadow}<path d="M27 87c0-25 7-37 23-37s23 12 23 37z" fill="#e0559b"/>
    <path d="M56 51c12 4 17 14 17 36H60c3-14 2-26-4-36z" fill="#97285f"/>
    <path d="M32 36c-4 8-4 16 0 20h8V34zM68 36c4 8 4 16 0 20h-8V34z" fill="#8a4b22"/>${face(38)}
    <path d="M27 29c4-15 34-22 47-9 4 5 0 10-6 10-14-3-28-3-41-1z" fill="#b93478"/><path d="M66 19c4-12 14-17 24-15-2 12-10 19-22 20z" fill="#ffd75e"/>
    <path d="M58 68 86 50" stroke="#5a3216" stroke-width="6" stroke-linecap="round"/><ellipse cx="46" cy="73" rx="19" ry="13" transform="rotate(-30 46 73)" fill="#c98238"/>
    <circle cx="48" cy="72" r="5" fill="#4a2810"/><path d="M36 79 84 51" stroke="#ffe9c2" stroke-width="1.500"/>`;
  OBJECT[6] = `${shadow}<path d="M35 25C20 24 17 14 18 4M24 19c-7 0-11-3-13-8M65 25c15-1 18-11 17-21M76 19c7 0 11-3 13-8" fill="none" stroke="#c9a06a" stroke-width="5" stroke-linecap="round"/>
    <path d="M26 87c0-26 8-37 24-37s24 11 24 37z" fill="#8a5f38"/><path d="M56 51c12 4 18 14 18 36H60c3-14 2-26-4-36z" fill="#54361c"/>
    <path d="M29 38c-2 12 0 22 5 26h32c5-4 7-14 5-26 0-26-42-26-42 0z" fill="#a8552a"/>${face(39)}
    <path d="M30 30c4-3 8-4 11-3-1 5-5 8-11 7zM40 24c4-4 8-5 11-4 0 5-3 8-9 9zM52 22c6-1 10 1 12 5-4 3-9 2-12-1zM62 27c5 0 8 3 9 7-4 1-8-1-10-4z" fill="#6fae3c"/>
    <path d="M30 62c12 10 28 10 40 0l-3 12c-10 6-24 6-34 0z" fill="#6fae3c"/><path d="M50 68l5 8-5 8-5-8z" fill="#48c7cf"/>`;

  // ---------- 怪物 ----------
  OBJECT.g = `${shadow}<path d="M29 87c-1-22 6-32 21-32s22 10 21 32z" fill="#7a5230"/>
    <path d="M56 56c11 4 16 13 15 31H60c2-12 1-23-4-31z" fill="#4e321b"/>
    <path d="M30 40 4 26c2 18 12 27 28 27zM70 40l26-14c-2 18-12 27-28 27z" fill="#a9b83a"/>
    <path d="M28 41c0-32 44-32 44 0 0 15-8 23-22 23s-22-8-22-23z" fill="#c0cf4a"/>
    <path d="M55 17c22 3 23 46-5 47 12-10 14-30 5-47z" fill="#83912a"/>
    <path d="M34 34l12 5v6c-7 2-12-3-12-11zM66 34l-12 5v6c7 2 12-3 12-11z" fill="#fff3b0"/>
    <circle cx="42" cy="41" r="2.8" fill="#8f1d14"/><circle cx="58" cy="41" r="2.8" fill="#8f1d14"/>
    <path d="M38 52h24l-3 6H41z" fill="#3d2513"/><path d="M41 52h5l-2 5zM54 52h5l-3 5z" fill="#fff"/>
    <path d="M80 86 86 54" stroke="#5a3a1f" stroke-width="7" stroke-linecap="round"/><path d="M86 57l3-17" stroke="#7d5730" stroke-width="13" stroke-linecap="round"/>`;

  const dragonSide = `<path d="M44 58C40 30 22 16 6 16c4 10 4 18 1 27 9-2 13 2 14 10 6-4 13-1 23 5z" fill="#8d2f12"/>
    <path d="M30 86C10 86 2 74 6 60c4 10 12 12 24 8z" fill="#c9481d"/>
    <path d="M22 80c0-20 14-27 27-27 6 0 5-22 17-27l20 26c-10 4-12 8-13 16-1 11-9 18-21 18H28c-4 0-6-2-6-6z" fill="#e2612a"/>
    <path d="M50 86c12-1 19-7 21-18 1-7 3-11 8-13-8-1-14 3-16 11-2 9-7 15-13 20z" fill="#ffd27a"/>
    <path d="M56 38c-2-16 10-22 21-19l18 13c3 3 2 9-3 10l-16 3c-8 1-18 0-20-7z" fill="#e2612a"/>
    <path d="M62 20 50 6c12 0 18 3 22 12z" fill="#ffe9c2"/><circle cx="75" cy="29" r="4" fill="#fff3b0"/><circle cx="76.500" cy="29" r="2" fill="#2b1a12"/>
    <path d="M78 41l16-4" stroke="#8d2f12" stroke-width="3" stroke-linecap="round"/>
    <path d="M32 78h9v11h-9zM54 78h9v11h-9z" fill="#b63f17"/>`;
  const dragonBody = `<path d="M40 52C30 30 16 26 3 30c6 7 7 15 5 24 9-2 13 2 15 10 5-4 10-4 17-2zM60 52c10-22 24-26 37-22-6 7-7 15-5 24-9-2-13 2-15 10-5-4-10-4-17-2z" fill="#8d2f12"/>
    <path d="M27 72c0-17 9-26 23-26s23 9 23 26c0 11-9 17-23 17s-23-6-23-17z" fill="#e2612a"/>`;
  const horns = '<path d="M37 24 27 5c10 2 16 7 19 15zM63 24 73 5c-10 2-16 7-19 15z" fill="#ffe9c2"/>';
  const DRAGON = {
    '>': dragonSide,
    '<': `<g transform="matrix(-1 0 0 1 100 0)">${dragonSide}</g>`,
    v: `${dragonBody}<path d="M37 74c0-12 5-19 13-19s13 7 13 19c0 9-5 14-13 14s-13-5-13-14z" fill="#ffd27a"/>${horns}
      <path d="M31 31c0-22 38-22 38 0 0 8-5 12-6 20-1 7-6 10-13 10s-12-3-13-10c-1-8-6-12-6-20z" fill="#e2612a"/>
      <circle cx="41" cy="33" r="4.500" fill="#fff3b0"/><circle cx="59" cy="33" r="4.500" fill="#fff3b0"/><circle cx="41" cy="34" r="2.200" fill="#2b1a12"/><circle cx="59" cy="34" r="2.200" fill="#2b1a12"/>
      <circle cx="45" cy="51" r="2.500" fill="#8d2f12"/><circle cx="55" cy="51" r="2.500" fill="#8d2f12"/>`,
    '^': `<path d="M50 80c14 0 24 4 22 14-8-4-18-3-26-2z" fill="#c9481d"/>${dragonBody}
      <path d="M31 34c0-10 6-14 8-20 2-7 20-7 22 0 2 6 8 10 8 20 0 12-8 18-19 18s-19-6-19-18z" fill="#e2612a"/>${horns}
      <path d="M50 22l6 12H44zM50 38l7 13H43zM50 55l7 13H43zM50 71l6 11H44z" fill="#8d2f12"/>`,
  };
  const CHEVRON = { '^': 0, '>': 90, v: 180, '<': 270 };
  for (const [ch, art] of Object.entries(DRAGON)) { // 邊緣的小箭頭標出噴火方向
    OBJECT[ch] = `${shadow}${art}<path d="M50 0 60 9H40z" transform="rotate(${CHEVRON[ch]} 50 50)" fill="#ffb02e" stroke="#7a2408" stroke-width="2"/>`;
  }

  // ---------- 鏡子 ----------
  // 沿對角線立著的鏡子：亮的一面是鏡面，深色木板是背面。先畫朝右上的，再轉到其他方向。
  const mirror = `<path d="M9 21 21 9 91 79 79 91z" fill="#2b1c12" opacity=".3" transform="translate(-3 5)"/>
    <path d="M6 22 14 14 86 86 78 94z" fill="#5a3a1f"/><path d="M14 14 22 6 94 78 86 86z" fill="#e3b341"/>
    <path d="M20 14 25 9 91 75 86 80z" fill="#bff0ff"/><path d="M36 25 41 25 58 42 53 42zM64 53 67 53 76 62 73 62z" fill="#fff"/>
    <g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M60 40 78 22M78 22v14M78 22H64" stroke="#fff" stroke-width="14"/>
    <path d="M60 40 78 22M78 22v14M78 22H64" stroke="#14707f" stroke-width="7"/></g>`;
  const MIRROR_TURN = { e: 0, x: 90, z: 180, q: 270 };
  for (const [ch, turn] of Object.entries(MIRROR_TURN)) OBJECT[ch] = `<g transform="rotate(${turn} 50 50)">${mirror}</g>`;

  // ---------- 石塊與雷射 ----------
  OBJECT.s = `${shadow}<path d="M12 74 17 34 38 15 68 18 88 42 86 78 66 88H28z" fill="#b8863b"/>
    <path d="M17 34 38 15 68 18 88 42 60 47 36 41z" fill="#e0b566"/><path d="M60 47 88 42 86 78 66 88z" fill="#8a5f24"/>
    <path d="M36 41 60 47 66 88H28L12 74 17 34z" fill="#c4934a"/><path d="M27 58l13 5-4 13M71 60l8 9M43 26l12 3" fill="none" stroke="#6f4a19" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;

  // 發射器上的字是效果，不靠顏色也分得出來
  const LASER = {
    r: { fill: '#e5352b', dark: '#7d120c', mark: '開', name: '撞開關著的門' },
    g: { fill: '#22b04b', dark: '#0d5a23', mark: '穿', name: '走進牆壁' },
    y: { fill: '#f7d416', dark: '#7a6200', mark: '碎', name: '打碎正前方的東西' },
    c: { fill: '#19c3de', dark: '#0a5e6d', mark: '力', name: '能推一個東西' },
    p: { fill: '#a44bf0', dark: '#4d1484', mark: '傳', name: '沿著光傳送，浮在水上' },
    o: { fill: '#ff8a1c', dark: '#8a3f00', mark: '跳', name: '一次走兩格' },
  };
  const TURN = { up: 0, right: 90, down: 180, left: 270 };
  for (const [ch, { color, dir }] of Object.entries(E.LASERS)) {
    const c = LASER[color];
    OBJECT[ch] = `${shadow}<g transform="rotate(${TURN[dir]} 50 50)"><path d="M34 26 38 3H62L66 26z" fill="${c.fill}" stroke="#20282c" stroke-width="5" stroke-linejoin="round"/></g>
      <rect x="15" y="15" width="70" height="70" rx="16" fill="#39454b" stroke="#20282c" stroke-width="4"/>
      <circle cx="50" cy="50" r="28" fill="${c.dark}" stroke="${c.fill}" stroke-width="6"/>
      <text x="50" y="63" text-anchor="middle" font-size="36" font-weight="900" fill="#fff">${c.mark}</text>`;
  }

  /** 光線。同一格可能有好幾道光，所以每種顏色錯開一點，疊在一起時都看得到。 */
  function beamArt({ color, path }) {
    const shift = (E.LASER_COLORS.indexOf(color) - 2.5) * 9;
    const points = path.map(([x, y]) => `${x * 100 + 50 + shift},${y * 100 + 50 + shift}`).join(' ');
    const { fill, dark } = LASER[color];
    return `<polyline points="${points}" stroke="${fill}" stroke-width="26" opacity=".3"/><polyline points="${points}" stroke="${dark}" stroke-width="11"/><polyline points="${points}" stroke="${fill}" stroke-width="7"/>`;
  }

  /** 場上有哪些雷射，各有什麼效果，以及還差幾顆鑽石才會啟動；沒有雷射就是空字串。 */
  function laserLegend(level, state) {
    const effects = laserEffects(state);
    const { filled, total } = E.countBases(level, state.pieces);
    return effects && total ? `<span>鑽石底座 ${filled} / ${total}，雷射${filled === total ? '已啟動' : '未啟動'}</span>${effects}` : effects;
  }

  const laserEffects = (state) => E.LASER_COLORS.filter((c) => state.pieces.some((p) => p.alive && E.LASERS[p.form]?.color === c))
    .map((c) => `<span><i style="background:${LASER[c].fill}"></i>${E.LASER_NAMES[c]}：${LASER[c].name}</span>`).join('');

  /** 被德魯伊變成水晶的東西：把本人封在透明的水晶裡，看得出原本是誰。 */
  const frozen = (ch) => `${shadow}<path d="M50 1 87 28 77 88H23L13 28z" fill="#c9f6f5"/>
    <g transform="translate(18 21) scale(.64)">${OBJECT[ch]}</g>
    <path d="M50 1 87 28 77 88H23L13 28z" fill="#48c7cf" opacity=".28"/>
    <path d="M50 1 87 28 64 22zM50 1 13 28l23-6z" fill="#fff" opacity=".65"/><path d="M87 28 77 88H67l6-56z" fill="#1f8b9b" opacity=".5"/>
    <path d="M50 1 87 28 77 88H23L13 28z" fill="none" stroke="#1f8b9b" stroke-width="4" stroke-linejoin="round"/>
    <path d="M22 36l6 40" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`;

  /** 鑽石變成的樹叢：樹上露出鑽石，看得出恢復後不是普通水晶。 */
  const DIAMOND_TREE = `${OBJECT.T}<g transform="translate(32 34) scale(.36)">${gem}</g>`;

  function pieceArt({ ch, form }) {
    if (form === 'c' && ch !== 'c') return frozen(ch);
    return form === 'T' && ch === 'd' ? DIAMOND_TREE : OBJECT[form];
  }

  const flame = `<path d="M-4 50C10 22 34 34 48 24c16-8 34 2 56 26-22 24-40 34-56 26C34 66 10 78-4 50z" fill="#f2601d"/>
    <path d="M0 50c14-15 28-8 42-14 14-5 26 2 44 14-18 12-30 19-44 14C28 58 14 65 0 50z" fill="#ffc23d"/>
    <path d="M8 50c14-7 34-7 56 0-22 7-42 7-56 0z" fill="#fff3c4"/>`;
  const slash = '<path d="M22 18c22 14 40 34 52 64M42 12c18 14 32 32 42 56M10 34c20 12 36 28 46 52" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>';

  const shield = '<circle cx="50" cy="50" r="44" fill="#fff6cf" opacity=".75"/><circle cx="50" cy="50" r="44" fill="none" stroke="#e3b341" stroke-width="6"/>';

  /** 有護盾時一直圍著英雄的光圈。 */
  const SHIELD = '<g class="shield"><circle cx="50" cy="50" r="46" fill="#fff6cf" opacity=".3"/><circle cx="50" cy="50" r="46" fill="none" stroke="#8a5a00" stroke-width="7"/><circle cx="50" cy="50" r="46" fill="none" stroke="#ffd35c" stroke-width="4"/></g>';

  /** 打到目標的攻擊特效（受祭司保護時多一圈護盾），畫出來後會自己淡出。 */
  function attackArt({ kind, cells, saved }) {
    const turn = { right: 0, down: 90, left: 180, up: 270 };
    return cells.map(([x, y, dir]) => `<g transform="translate(${x * 100} ${y * 100})">${
      kind === 'fire' ? `<g transform="rotate(${turn[dir]} 50 50)">${flame}</g>` : slash}${
      saved.length && x === cells.at(-1)[0] && y === cells.at(-1)[1] ? shield : ''}</g>`).join('');
  }

  /** 反射的輔助線：從物件經過鏡子到落點，落點畫出反射後的樣子；被擋住時整條變紅並打叉。 */
  function guideArt({ piece, path, blocked }, occupied, w, h) {
    const inside = (v, size) => Math.min(Math.max(v, -0.2), size - 0.8); // 會飛出地圖的，叉叉畫在邊界內側
    const points = path.map(([x, y]) => [inside(x, w), inside(y, h)]);
    const line = points.map(([x, y]) => `${x * 100 + 50},${y * 100 + 50}`).join(' ');
    const [x, y] = points.at(-1);
    const end = blocked ? '<path class="cross" d="M30 30 70 70M70 30 30 70"/>'
      : `<g opacity="${occupied ? 0 : 0.6}">${pieceArt(piece)}</g><rect x="7" y="7" width="86" height="86" rx="14"/>`;
    return `<g class="${blocked ? 'blocked' : ''}"><polyline class="under" points="${line}"/><polyline points="${line}"/>
      <g transform="translate(${x * 100} ${y * 100})">${end}</g></g>`;
  }

  const goal = `<rect x="7" y="7" width="86" height="86" rx="12" fill="#f7f3d6" opacity=".9"/>
    <rect x="14" y="14" width="72" height="72" rx="8" fill="none" stroke="#d39b1d" stroke-width="4"/>
    <path d="M50 21 57 43 79 50 57 57 50 79 43 57 21 50 43 43z" fill="#e7a91f"/><path d="M50 21v58L43 57 21 50l22-7z" fill="#ffd969"/>`;

  function monsterDoor(open) {
    if (open) {
      return `<rect x="5" y="5" width="90" height="90" fill="#3a2028" opacity=".2"/>
        <path d="M4 26V4h22M74 4h22v22M96 74v22H74M26 96H4V74" fill="none" stroke="#5b2630" stroke-width="9"/>`;
    }
    return `<rect x="3" y="3" width="94" height="94" rx="6" fill="#241519"/>
      <path d="M12 9h14v82H12zM32 9h14v82H32zM54 9h14v82H54zM74 9h14v82H74z" fill="#6d3440"/>
      <path d="M22 45c0-38 56-38 56 0 0 12-5 16-11 19v13H33V64c-6-3-11-7-11-19z" fill="#f1e4cf" stroke="#241519" stroke-width="5"/>
      <path d="M31 46c0-10 15-8 15 1 0 8-15 8-15-1zM69 46c0-10-15-8-15 1 0 8 15 8 15-1z" fill="#b3261e"/>
      <path d="M50 54l5 9H45z" fill="#241519"/><path d="M43 67v10M50 67v10M57 67v10" stroke="#241519" stroke-width="3"/>`;
  }

  /** 水；填平後變成嵌著水晶的石板，看得出這裡原本是水。 */
  function waterArt(filled) {
    if (filled) {
      return `<path d="M0 0h100v100H0z" fill="#2f86b8"/><rect x="5" y="5" width="90" height="90" rx="10" fill="#8ccfd2"/>
        <path d="M5 15A10 10 0 0 1 15 5h70a10 10 0 0 1 10 10L50 42z" fill="#c4eeec"/><path d="M95 15v70a10 10 0 0 1-10 10L50 42z" fill="#6bb3b9"/>
        <rect x="5" y="5" width="90" height="90" rx="10" fill="none" stroke="#3f8f99" stroke-width="3"/>`;
    }
    return `<path d="M0 0h100v100H0z" fill="#2f86b8"/><path d="M0 0h100v12H0z" fill="#23698f"/>
      <path d="M8 34q10-10 20 0t20 0M52 58q10-10 20 0t20 0M12 82q10-10 20 0t20 0" fill="none" stroke="#9bdcf2" stroke-width="5" stroke-linecap="round"/>`;
  }

  /** 鑽石底座：菱形凹槽。填滿後發亮，四角的燈也會亮，鑽石蓋住中間時仍看得出來。 */
  const baseArt = (filled) => `<rect x="5" y="5" width="90" height="90" rx="12" fill="#33425f"/>
    <rect x="11" y="11" width="78" height="78" rx="8" fill="${filled ? '#a9d4ff' : '#566a92'}"/>
    <path d="M32 26h36l17 19-35 38-35-38z" fill="${filled ? '#e8f5ff' : '#1f2a42'}" stroke="${filled ? '#fff' : '#a9bce0'}" stroke-width="4" stroke-linejoin="round"${filled ? '' : ' stroke-dasharray="9 6"'}/>
    <g fill="${filled ? '#ffe45c' : '#1f2a42'}" stroke="#33425f" stroke-width="2"><circle cx="17" cy="17" r="6"/><circle cx="83" cy="17" r="6"/><circle cx="17" cy="83" r="6"/><circle cx="83" cy="83" r="6"/></g>`;

  function floorArt(ch, down) {
    if (ch === '.') return '';
    if (ch === '*') return goal;
    if (ch === '~') return waterArt(down);
    if (ch === 'M') return monsterDoor(down);
    if (ch === 'o') return baseArt(down);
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
  const icon = (layer, ch) => svgIcon(layer === 'objects' ? OBJECT[ch] : floorArt(ch, false));
  const svgIcon = (art) => `<svg viewBox="0 0 100 100" aria-hidden="true">${art}</svg>`;

  /** 物件現在的樣子，變成水晶的會畫成水晶。 */
  const pieceIcon = (piece) => svgIcon(pieceArt(piece));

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
      svg.innerHTML = '<g class="ground"></g><g class="fences"></g><g class="beams"></g><g class="field"></g><g class="threats"></g><g class="pieces"></g><g class="guides"></g><g class="effects"></g><g class="overlay"></g>';
    }
    let ground = '';
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const f = level.floor[y][x];
        const o = level.objects[y][x];
        const pressed = E.isPlate(f) && state.pieces.some((p) => p.alive && p.x === x && p.y === y);
        const down = pressed || (f === 'o' && state.pieces.some((p) => p.alive && p.form === 'd' && p.x === x && p.y === y)) || (f === '~' && !E.isWater(level, state.filled, x, y)) || (E.isDoor(f) && !E.isShut(level, state.open, x, y));
        ground += `<g transform="translate(${x * 100} ${y * 100})"><rect class="tile${(x + y) % 2 ? ' odd' : ''}" width="100" height="100"/>${
          floorArt(f, down)}${o === '#' ? OBJECT[o] : ''}</g>`;
      }
    }
    svg.querySelector('.ground').innerHTML = ground;

    svg.querySelector('.fences').innerHTML = ['v', 'h'].flatMap((kind) => level.fences[kind].flatMap((row, y) =>
      [...row].map((ch, x) => (ch === 'x' ? fenceArt({ kind, x, y }) : '')))).join('');

    svg.querySelector('.beams').innerHTML = E.findBeams(level, state.pieces, state.open).map(beamArt).join('');

    const bards = options.active === '5' ? state.pieces.filter((p) => p.form === '5' && p.alive) : [];
    svg.querySelector('.field').innerHTML = bards.map((bard) => `<rect x="${(bard.x - E.FIELD) * 100 + 5}" y="${(bard.y - E.FIELD) * 100 + 5}"
      width="${E.FIELD * 200 + 90}" height="${E.FIELD * 200 + 90}" rx="22"/>`).join('');

    // 設計時標出火龍現在會燒到的格子
    svg.querySelector('.threats').innerHTML = !options.showFire ? '' : E.findAttacks(level, state.pieces, state.open)
      .filter((a) => a.kind === 'fire')
      .flatMap((a) => a.cells.map(([x, y]) => `<rect x="${x * 100 + 8}" y="${y * 100 + 8}" width="84" height="84" rx="10"/>`)).join('');
    svg.querySelector('.guides').innerHTML = (options.guides || []).map((image) =>
      guideArt(image, state.pieces.some((p) => p.alive && p.x === image.piece.x && p.y === image.piece.y), w, h)).join('');
    svg.querySelector('.effects').innerHTML =
      options.attacks?.length ? `<g class="flash">${options.attacks.map(attackArt).join('')}</g>` : ''; // 換新節點，動畫才會重播

    const bases = E.countBases(level, state.pieces);
    const dark = bases.filled < bases.total; // 雷射還沒啟動
    const layer = svg.querySelector('.pieces');
    const old = new Map([...layer.children].map((n) => [n.dataset.key, n]));
    for (const p of state.pieces) {
      const key = `${p.id}${p.ch}${p.form}`; // 變身時換新節點
      let node = old.get(key);
      old.delete(key);
      if (!node) {
        node = document.createElementNS(NS, 'g');
        node.dataset.key = key;
        node.innerHTML = pieceArt(p) + (E.isHero(p.form) ? SHIELD : ''); // 平常藏起來，有護盾才顯示
        layer.append(node);
      }
      node.setAttribute('class', `piece${p.form === options.active ? ' active' : ''}${state.shielded.includes(p.id) ? ' shielded' : ''}${dark && E.isLaser(p.form) ? ' dark' : ''}${p.alive ? '' : p.sunk ? ' sunk' : ' gone'}`);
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

  root.HaulingBoard = { COLOR, FENCE_ICON, LASER, draw, icon, pieceIcon, laserLegend, cellAt, edgeNear };
})(self);
