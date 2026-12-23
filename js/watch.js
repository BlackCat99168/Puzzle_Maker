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
  let info = {}; // { readyAt, model, aiModel, misses, pending }；舊房間沒有 readyAt 和 model
  let waiting = false; // AI 還沒讀完規則，這時不會收到關卡
  let skew = 0; // 這台裝置的時鐘比伺服器快多少
  let tickTimer = 0;
  // 每次操作之後的畫面，第一個是開局：{ state, steps, move, note, deaths, at, misses }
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

遊玩說明：${location.origin}/play.txt
房間網址：${location.origin}/api/rooms/${id}
操作密碼（X-Play-Key）：${key}

1. 先讀完遊玩說明和裡面提到的規則。
2. 準備好之後，照說明送出 ready，並在 model 填寫你的模型名稱和版本。這時才會收到地圖，並開始計時。
3. 開始解題，通關或卡住時告訴我結果。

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

  let source = null; // 等著開房的關卡

  function invite(level) {
    source = level;
    $('invite-error').textContent = '';
    $('invite').showModal();
  }

  async function start(e) {
    e.preventDefault();
    $('invite-ok').disabled = true;
    $('invite-error').textContent = '';
    try {
      const { game: g, version, name, floor, objects, fences } = source;
      root.Online.saveAuthor(); // 之後要靠這把金鑰認出是誰開的房
      const { id, key } = await root.Online.request('/api/rooms', 'POST',
        { level: { game: g, version, name, floor, objects, fences }, public: $('invite-public').checked });
      try {
        sessionStorage.setItem(keyName(id), key);
      } catch { /* 不能儲存時，關掉視窗後就拿不回密碼 */ }
      $('invite').close();
      root.App.watch(id);
      showPrompt(id, key);
    } catch (err) {
      $('invite-error').textContent = err.message;
    } finally {
      $('invite-ok').disabled = false;
    }
  }

  // ---------- 連線 ----------

  function open(id) {
    close();
    room = id;
    reset();
    live = true;
    board.replaceChildren();
    $('watch-log').replaceChildren();
    $('watch-prompt').hidden = !loadKey(id);
    render();
    if (!root.Online.available) return fail(root.Online.OFFLINE);
    tickTimer = setInterval(renderTime, 1000);
    connect();
  }

  function reset() {
    level = null;
    game = null;
    info = {};
    waiting = false;
    frames = [];
    cursor = 0;
  }

  function close() {
    room = null;
    clearInterval(tickTimer);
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
    if (message.waiting) {
      reset();
      waiting = connected = true;
      retry = 0;
    } else if (message.model && !message.level) {
      info.model = message.model;
    } else if (message.misses !== undefined && !message.level) {
      Object.assign(info, message);
    } else if (message.level) {
      waiting = false;
      info = message;
      skew = message.now ? Date.now() - message.now : 0;
      const at = cursor;
      const first = !frames.length;
      ({ level, maxActions } = message);
      game = G.create(level);
      frames = [snapshot()];
      $('watch-log').replaceChildren();
      message.log.forEach(add);
      connected = true;
      retry = 0;
      cursor = first || live ? frames.length - 1 : Math.min(at, frames.length - 1);
    } else if (message.index === frames.length - 1) {
      add(message.entry);
      info.pending = 0;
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
    const from = index > 1 ? frames[index - 1].at : info.readyAt;
    if (from) {
      const time = document.createElement('small');
      time.textContent = `${((entry.at - from) / 1000).toFixed(1)} 秒${entry.misses ? `，含 ${entry.misses} 次無效操作` : ''}`;
      b.append(time);
    }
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

  /** 毫秒寫成 分:秒，超過一小時才寫小時。 */
  function clock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const two = (n) => String(n).padStart(2, '0');
    return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  }

  /** 計時的起點：給出地圖的時間。舊房間沒有記錄，改從第一步算起。 */
  const began = () => info.readyAt || frames[1]?.at;
  const lastAt = () => frames[frames.length - 1]?.at || began();
  const idle = () => Date.now() - skew - lastAt() > G.IDLE;

  function renderTime() {
    const from = began();
    $('watch-time').hidden = !from;
    if (!from) return;
    const at = frames[cursor].at || from;
    const running = live && !over() && !idle();
    const parts = [`總時間 ${clock((running ? Date.now() - skew : at) - from)}`];
    if (running) parts.push(`這一步 ${clock(Date.now() - skew - at)}`);
    let slowest = 0;
    for (let i = info.readyAt ? 1 : 2; i <= cursor; i++) {
      if (!slowest || spent(i) > spent(slowest)) slowest = i;
    }
    if (slowest) parts.push(`最久是第 ${slowest} 次操作 ${clock(spent(slowest))}`);
    if (live && info.misses) parts.push(`無效操作 ${info.misses} 次`);
    $('watch-time').textContent = parts.join('・');
    if (live && !over() && idle()) $('watch-status').textContent = status(); // 看著看著就停住了
  }
  const spent = (i) => frames[i].at - (i > 1 ? frames[i - 1].at : info.readyAt);

  function status() {
    if (waiting) return connected ? 'AI 正在閱讀規則，準備好之後就會開始。' : '連線中斷，正在重新連線…';
    if (!frames.length) return '連線中…';
    const frame = frames[cursor];
    const steps = `第 ${frame.steps} 步`;
    if (frame.state.won) return `通關！共 ${frame.steps} 步。`;
    if (frame.state.lost) return `${frame.deaths.join('、')}。AI 需要回到上一步或重新開始。`;
    if (!live) return `${playTimer ? '重播中' : '回顧中'}，${steps}`;
    if (over()) return `${maxActions} 次操作用完了，沒有通關。`;
    if (idle()) return `中途停止，${steps}。AI 超過 30 分鐘沒有操作。`;
    if (!connected) return `連線中斷，正在重新連線…（${steps}）`;
    return frames.length === 1 ? 'AI 拿到地圖了，正在想第一步…' : `即時觀看中，${steps}`;
  }

  function render() {
    $('watch-status').classList.remove('problem');
    $('watch-status').textContent = status();
    $('watch-name').textContent = level ? level.name : 'AI 遊玩';
    board.toggleAttribute('hidden', !level);
    $('watch-model').textContent = !level ? '' : info.model
      ? `模型：${info.model}（${info.model === info.aiModel ? 'AI 自填' : `使用者更正，AI 填的是 ${info.aiModel}`}）` : '未填模型';
    renderTime();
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

  $('invite-form').addEventListener('submit', start);
  $('invite-cancel').onclick = () => $('invite').close();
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

  root.Watch = { open, close, invite, clock };
})(self);
