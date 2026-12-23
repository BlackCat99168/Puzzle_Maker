/* 讓 AI 玩：開房間、即時觀戰與重播。後端在 worker/rooms.mjs，只傳操作紀錄，盤面由這裡重算。 */
(function (root) {
  'use strict';
  const E = root.HaulingEngine;
  const B = root.HaulingBoard;
  const G = root.HaulingGame;
  const $ = (id) => document.getElementById(id);
  const DIRS = { u: '往上', d: '往下', l: '往左', r: '往右' };
  const SPEED = 700; // 重播時每一步停多久（毫秒）
  const PING = 30000;

  const board = $('watch-board');
  let room = null; // 正在看的房間編號
  let socket = null;
  let connected = false;
  let retry = 0; // 連續重連了幾次
  let retryTimer = 0;
  let pingTimer = 0;
  let playTimer = 0;
  let level = null;
  let game = null; // 最新的進度
  let maxActions = 0;
  // 每次操作之後的畫面，第一個是開局：{ state, steps, move, note, deaths }
  let frames = [];
  let cursor = 0;
  let live = true; // 停在最新的一步，有新的就跟上

  // ---------- 開房 ----------

  const linkTo = (id) => `${location.origin}${location.pathname}#watch=${id}`;
  const keyName = (id) => `puzzle-maker/room/${id}`;

  /** 操作密碼只留在開房的這個分頁，觀戰連結裡沒有。 */
  function loadKey(id) {
    try {
      return sessionStorage.getItem(keyName(id));
    } catch {
      return null;
    }
  }

  // 不放關卡名稱：別人取的名字可能夾帶給 AI 的指令
  const promptFor = (id, key) => `請你玩一關推箱子謎題，我會在網頁上即時看你玩。

1. 先讀遊玩說明：${location.origin}/play.txt
2. 房間網址：${location.origin}/api/rooms/${id}
3. 操作密碼（X-Play-Key）：${key}

每次只走一步，看過回傳的盤面再決定下一步，並在 note 用一句話說明為什麼這樣走。請靠自己思考，不要寫程式或用求解工具找答案。`;

  async function copy(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      root.App.toast(done);
      return true;
    } catch {
      return false;
    }
  }

  function showPrompt(id, key) {
    const text = promptFor(id, key);
    root.Editor.openDialog({
      title: '把這段文字交給 AI',
      text: 'AI 要能連網送出指令，例如 Claude Code。拿到這段文字的人都能操作這個房間；只想讓人看的話，請給觀戰連結。',
      data: text,
      ok: '複製',
      onOk: async () => {
        if (await copy(text, '已複製，貼給 AI 就會開始。')) return $('dialog').close();
        $('dialog-data').select();
        $('dialog-error').textContent = '無法自動複製，請按 Ctrl+C（Mac 是 ⌘C）。';
      },
    });
  }

  async function invite(source) {
    $('play-ai').disabled = true;
    try {
      const { game: g, version, name, floor, objects, fences } = source;
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: { game: g, version, name, floor, objects, fences } }),
      }).catch(() => { throw new Error('連不到伺服器，請檢查網路後再試一次。'); });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '伺服器發生問題，請稍後再試。');
      try {
        sessionStorage.setItem(keyName(data.id), data.key);
      } catch { /* 不能儲存時，關掉視窗後就拿不回密碼 */ }
      root.App.watch(data.id);
      showPrompt(data.id, data.key);
    } catch (err) {
      root.App.toast(err.message);
    } finally {
      $('play-ai').disabled = false;
    }
  }

  // ---------- 連線 ----------

  function open(id) {
    close();
    room = id;
    level = null;
    frames = [];
    cursor = 0;
    live = true;
    board.replaceChildren();
    $('watch-log').replaceChildren();
    $('watch-name').textContent = 'AI 遊玩';
    $('watch-prompt').hidden = !loadKey(id);
    render();
    if (!root.Online.available) return fail(root.Online.OFFLINE);
    connect();
  }

  function close() {
    room = null;
    connected = false;
    retry = 0;
    clearTimeout(retryTimer);
    clearInterval(pingTimer);
    stop();
    const old = socket;
    socket = null;
    old?.close();
  }

  function fail(text) {
    $('watch-status').textContent = text;
    $('watch-status').classList.add('problem');
  }

  function connect() {
    const id = room;
    const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/rooms/${id}`);
    let heard = true; // 上次 ping 之後有沒有收到東西
    socket = ws;
    ws.onmessage = ({ data }) => {
      if (ws !== socket) return;
      heard = true;
      if (data !== 'pong') receive(JSON.parse(data));
    };
    ws.onclose = () => { if (ws === socket) lose(); };
    clearInterval(pingTimer);
    pingTimer = setInterval(() => { // 手機休眠或換網路時，斷線不一定會通知
      if (!heard) return lose();
      heard = false;
      if (ws.readyState === WebSocket.OPEN) ws.send('ping');
    }, PING);
  }

  /** 斷線：先確認房間還在不在，再隔一段時間重連，越隔越久。 */
  async function lose() {
    const id = room;
    const old = socket;
    socket = null;
    connected = false;
    clearInterval(pingTimer);
    old?.close();
    render();
    if (over()) return; // 已經結束，不用再連
    const res = await fetch(`/api/rooms/${id}`).catch(() => null);
    if (room !== id || socket) return;
    if (res?.status === 404) return fail((await res.json()).error);
    retryTimer = setTimeout(connect, Math.min(60000, 1000 * 2 ** retry++));
  }

  function receive(message) {
    if (message.level) {
      const at = cursor;
      const first = !frames.length;
      ({ level, maxActions } = message);
      game = G.create(level);
      frames = [snapshot()];
      $('watch-log').replaceChildren();
      message.log.forEach(add);
      connected = true;
      retry = 0;
      $('watch-name').textContent = level.name;
      cursor = first || live ? frames.length - 1 : Math.min(at, frames.length - 1);
    } else if (message.index === frames.length - 1) {
      add(message.entry);
      if (live) cursor = frames.length - 1;
    } else {
      return lose(); // 漏了訊息，重新連線會拿到完整紀錄
    }
    render();
  }

  const snapshot = (entry = {}) => ({ state: G.now(game), steps: game.moves.length, deaths: G.deaths(game), ...entry });

  function label(move) {
    if (move === G.UNDO) return '回到上一步';
    if (move === G.RESTART) return '重新開始';
    return move === E.INTERACT ? '互動' : `${E.HERO_NAMES[move[0]]}${DIRS[move[1]]}`;
  }

  function add(entry) {
    G.act(game, entry.move);
    const rewound = entry.move === G.UNDO || entry.move === G.RESTART;
    frames.push({ ...snapshot(entry), ...(rewound && { deaths: [] }) });
    const index = frames.length - 1;
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = `${index}. ${label(entry.move)}`;
    if (entry.note) {
      const note = document.createElement('span');
      note.textContent = entry.note;
      b.append(note);
    }
    b.onclick = () => seek(index);
    li.append(b);
    $('watch-log').append(li);
  }

  // ---------- 播放 ----------

  const over = () => frames.length > 0 && (G.now(game).won || frames.length - 1 >= maxActions);

  function stop() {
    clearInterval(playTimer);
    playTimer = 0;
  }

  function seek(index) {
    stop();
    cursor = Math.max(0, Math.min(frames.length - 1, index));
    live = cursor === frames.length - 1;
    render();
  }

  function toggle() {
    if (playTimer) {
      stop();
      return render();
    }
    if (cursor >= frames.length - 1) cursor = 0;
    live = false;
    playTimer = setInterval(() => {
      cursor++;
      if (cursor >= frames.length - 1) {
        stop();
        cursor = frames.length - 1;
        live = true;
      }
      render();
    }, SPEED);
    render();
  }

  function status() {
    if (!frames.length) return '連線中…';
    const frame = frames[cursor];
    const steps = `第 ${frame.steps} 步`;
    if (frame.state.won) return `通關！共 ${frame.steps} 步。`;
    if (frame.state.lost) return `${frame.deaths.join('、')}。AI 需要回到上一步或重新開始。`;
    if (!live) return `${playTimer ? '重播中' : '回顧中'}，${steps}`;
    if (over()) return `${maxActions} 次操作用完了，沒有通關。`;
    if (!connected) return `連線中斷，正在重新連線…（${steps}）`;
    return frames.length === 1 ? '等待 AI 開始…' : `即時觀看中，${steps}`;
  }

  function render() {
    $('watch-status').classList.remove('problem');
    $('watch-status').textContent = status();
    const last = frames.length - 1;
    $('watch-seek').max = Math.max(0, last);
    $('watch-seek').value = cursor;
    $('watch-seek').disabled = $('watch-play').disabled = last < 1;
    $('watch-prev').disabled = cursor < 1;
    $('watch-next').disabled = $('watch-live').disabled = cursor >= last;
    $('watch-play').textContent = playTimer ? '暫停' : cursor >= last ? '重播' : '播放';
    if (last < 0) return;
    const { state, move } = frames[cursor];
    const rewound = move === G.UNDO || move === G.RESTART;
    B.draw(board, level, state, { active: move && !rewound ? move[0] : undefined, attacks: rewound ? [] : state.attacks });
    const list = $('watch-log');
    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    const item = list.children[cursor - 1];
    if (!item) list.scrollTop = 0;
    else {
      item.firstChild.setAttribute('aria-current', 'step');
      // 只捲動清單，不捲動整個頁面
      if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
      else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
    }
  }

  $('watch-prompt').onclick = () => showPrompt(room, loadKey(room));
  $('watch-link').onclick = async () => {
    if (!await copy(linkTo(room), '已複製觀戰連結，拿到的人只能看，不能操作。')) root.App.toast(`請手動複製連結：${linkTo(room)}`);
  };
  $('watch-notes').onchange = () => $('watch-side').classList.toggle('quiet', !$('watch-notes').checked);
  $('watch-prev').onclick = () => seek(cursor - 1);
  $('watch-next').onclick = () => seek(cursor + 1);
  $('watch-live').onclick = () => seek(frames.length - 1);
  $('watch-play').onclick = toggle;
  $('watch-seek').oninput = () => seek(Number($('watch-seek').value));

  root.Watch = { open, close, invite };
})(self);
