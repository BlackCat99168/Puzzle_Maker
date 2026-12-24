/* 線上關卡：瀏覽、開啟、發布與管理自己的關卡。後端在 worker/index.mjs。 */
(function (root) {
  'use strict';
  const E = root.HaulingEngine;
  const B = root.HaulingBoard;
  const $ = (id) => document.getElementById(id);
  const STORE = 'puzzle-maker/author';
  const available = /^https?:$/.test(location.protocol) && root.top === root; // 雙擊 index.html 或嵌在別的頁面預覽時，沒有後端可以連
  const OFFLINE = '線上功能要在網站版才能使用。可以先匯出關卡，再到網站上匯入。';

  const author = loadAuthor();
  const CATEGORIES = { main: '主線', community: '社群題庫', ai: 'AI 題庫' };
  const TABS = { ...CATEGORIES, mine: '我發布的' };
  const EMPTY = {
    main: '主線還沒有關卡。',
    community: '還沒有人發布關卡，來當第一個吧。',
    ai: 'AI 題庫還沒有關卡。按「AI 出題說明」看看怎麼讓 AI 出題。',
    mine: '你還沒有發布關卡。在設計介面按「發布到線上」，通關一次就能上傳。',
  };
  let tab = 'community';
  let next = null; // 下一頁的位置
  let loads = 0; // 只採用最後一次載入的結果

  // ---------- 作者身分 ----------

  function loadAuthor() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE));
      if (typeof saved.key === 'string') return { name: String(saved.name || ''), key: saved.key };
    } catch { /* 第一次使用，或瀏覽器不允許儲存 */ }
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    return { name: '', key: [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('') };
  }

  function saveAuthor() {
    try {
      localStorage.setItem(STORE, JSON.stringify(author));
    } catch {
      root.App.toast('這個瀏覽器無法記住你的作者身分，關掉頁面後就不能再修改這個關卡。');
    }
  }

  // ---------- 連線 ----------

  const api = (method, path, body) => request('/api/levels' + path, method, body);

  /** 呼叫後端，並附上作者金鑰；失敗就丟出可以直接顯示的錯誤。 */
  async function request(url, method = 'GET', body = undefined) {
    if (!available) throw new Error(OFFLINE);
    let res;
    let data;
    try {
      res = await fetch(url, {
        method,
        headers: { 'X-Author-Key': author.key, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
      });
      data = await res.json();
    } catch {
      throw new Error('連不到伺服器，請檢查網路後再試一次。');
    }
    if (!res.ok) throw Object.assign(new Error(data.error || '伺服器發生問題，請稍後再試。'), { status: res.status });
    return data;
  }

  const clean = (item) => ({ ...item, level: E.parseLevel(item.level) });
  const linkTo = (id) => `${location.origin}${location.pathname}#level=${id}`;

  // ---------- 難度與通關標示 ----------

  const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

  /** 在對話框裡放一排可以點的星星；get 沒選時是 null。 */
  function starPicker(box) {
    const group = `${box.id}-value`;
    box.classList.add('stars');
    box.append(...[0, 1, 2, 3, 4, 5].map((n) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      const text = document.createElement('span');
      Object.assign(input, { type: 'radio', name: group, value: n });
      input.setAttribute('aria-label', n ? `${n} 顆星` : '不填難度');
      text.textContent = n ? '★' : '不填';
      label.append(input, text);
      return label;
    }));
    const inputs = [...box.querySelectorAll('input')];
    return {
      get: () => Number(inputs.find((i) => i.checked).value) || null,
      set: (n) => { inputs[n || 0].checked = true; },
    };
  }
  const publishStars = starPicker($('publish-difficulty'));
  const renameStars = starPicker($('level-rename-difficulty'));

  /**
   * 這個瀏覽器的使用者玩這一關的結果，是 RESULTS 的其中一個，還沒有結果時是 null。
   * 自己發布的一定通關過，除非是用匯入的步驟發布。
   * 開始記錄之前發布的關卡沒有紀錄，就從題庫和原稿判斷。
   */
  function resultOf(item) {
    const saved = root.Cleared.get(item.level) ?? (item.mine && item.category !== 'ai' && !root.Editor.importedOnline(item));
    return saved === true ? 'cleared' : saved || null;
  }
  const RESULTS = { cleared: '✓ 已通關', helped: '✓ 看過解答後通關', failed: '✗ 看了解答，還沒通關' };

  /** 放棄並查看解答：先確認，再把目前最短的解 { moves, by } 交給 show。看過解答或已經通關的，再看也不會有影響，直接播放。 */
  function giveUp(item, show) {
    const result = resultOf(item);
    const reveal = async () => {
      const { solutions } = await api('GET', `/${item.id}/solution`);
      const solution = solutions.find((s) => !E.checkProof(item.level, s.moves)); // 規則改版後，舊的解可能走不通
      if (!solution) throw new Error('解答和這張地圖對不上，作者可能剛改過，請重新整理再試。');
      if (result === 'cleared') root.Cleared.mark(item.level); // 靠推斷得出的綠框也記下來，才不會被當成放棄
      else root.Cleared.giveUp(item.level);
      show(solution);
    };
    if (result) return reveal().catch((err) => root.App.toast(err.message));
    root.Editor.openDialog({
      title: '放棄，查看解答',
      text: '會播放目前全平台最短的解。看了解答，這一關會標成紅框，代表沒有通關。之後自己通關，會變成黃框。',
      ok: '查看解答',
      onOk: async () => {
        $('dialog-ok').disabled = true;
        try {
          await reveal();
          $('dialog').close();
        } catch (err) {
          $('dialog-error').textContent = err.message;
        } finally {
          $('dialog-ok').disabled = false;
        }
      },
    });
  }

  /** 通關了線上關卡：比目前最短的解還短才送出。送不出去也不影響通關，所以不顯示錯誤。 */
  async function submit(item, moves) {
    const steps = moves.length / 2;
    if (steps >= item.bestSteps) return;
    try {
      const { improved, bestSteps } = await api('POST', `/${item.id}/solution`, { moves });
      item.bestSteps = bestSteps;
      if (improved) root.App.toast(`你的 ${steps} 步是目前全平台最短的解！`);
    } catch { /* 沒有連線、太頻繁，或作者剛好改了地圖 */ }
  }

  // ---------- 列表 ----------

  function button(text, action, className = '') {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.className = className;
    b.onclick = action;
    return b;
  }

  function card(item) {
    const li = document.createElement('li');
    const open = button('', () => root.App.playOnline(item), 'open');
    const map = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    map.setAttribute('aria-hidden', 'true');
    B.draw(map, item.level, E.start(item.level));
    const name = document.createElement('strong');
    name.textContent = item.level.name;
    const info = document.createElement('span');
    info.textContent = `${tab === 'mine' ? `${CATEGORIES[item.category]}・` : ''}${item.author}・${new Date(item.createdAt).toLocaleDateString('zh-TW')}`;
    open.append(map, name);
    if (item.difficulty) {
      const rating = document.createElement('span');
      rating.className = 'rating';
      rating.textContent = stars(item.difficulty);
      rating.setAttribute('role', 'img');
      rating.setAttribute('aria-label', `難度 ${item.difficulty} 顆星`);
      open.append(rating);
    }
    open.append(info);
    const result = resultOf(item);
    if (result) {
      open.dataset.result = result;
      const mark = document.createElement('span');
      mark.className = 'mark';
      mark.textContent = RESULTS[result];
      open.append(mark);
    }
    li.append(open);
    if (item.mine) {
      const row = document.createElement('div');
      row.className = 'row';
      row.append(button('修改', () => edit(item)), button('名稱與難度', () => rename(item, li)), button('刪除', () => remove(item)));
      li.append(row);
    }
    return li;
  }

  async function load(more = false) {
    const ticket = ++loads;
    const list = $('online-levels');
    if (!more) list.replaceChildren();
    $('online-more').hidden = true;
    $('online-retry').hidden = true;
    $('online-status').textContent = '載入中…';
    for (const b of $('online-tabs').children) b.setAttribute('aria-pressed', b.dataset.tab === tab);
    try {
      const query = new URLSearchParams({ ...(tab === 'mine' ? { mine: 1 } : { category: tab }), ...(more && { cursor: next }) });
      const data = await api('GET', `?${query}`);
      if (ticket !== loads) return;
      list.append(...data.levels.map((l) => card(clean(l))));
      next = data.next;
      $('online-more').hidden = next === null;
      $('online-status').textContent = list.children.length ? '' : EMPTY[tab];
    } catch (err) {
      if (ticket !== loads) return;
      $('online-status').textContent = err.message;
      $('online-more').hidden = !more;
      $('online-retry').hidden = more || !available;
    }
  }

  /** 開啟分享連結指到的關卡。 */
  async function openLink(id) {
    try {
      root.App.playOnline(clean(await api('GET', `/${encodeURIComponent(id)}`)));
    } catch (err) {
      root.App.setMode('online');
      root.App.toast(err.message);
    }
  }

  async function copyLink(id) {
    try {
      await navigator.clipboard.writeText(linkTo(id));
      root.App.toast('已複製連結，傳給朋友就能玩。');
    } catch {
      root.App.toast(`請手動複製連結：${linkTo(id)}`);
    }
  }

  function edit(item) {
    root.Editor.openOnline(item);
    root.App.setMode('design');
    root.App.toast('修改後按「發布」，再通關一次就會更新線上版本。');
  }

  // ---------- 改名稱與難度 ----------

  let renaming = null; // { item, li }

  function rename(item, li) {
    renaming = { item, li };
    $('level-rename-name').value = item.level.name;
    renameStars.set(item.difficulty);
    $('level-rename-error').textContent = '';
    $('level-rename').showModal();
    $('level-rename-name').select();
  }

  $('level-rename-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { item, li } = renaming;
    $('level-rename-ok').disabled = true;
    $('level-rename-error').textContent = '';
    try {
      const { name, difficulty } = await api('PATCH', `/${item.id}`, { name: $('level-rename-name').value, difficulty: renameStars.get() });
      root.Editor.renamed(item.id, item.level.name, name, difficulty);
      li.replaceWith(card({ ...item, difficulty, level: { ...item.level, name } })); // 只換這一張，不用重新載入整個列表
      $('level-rename').close();
      root.App.toast('已儲存名稱與難度。');
    } catch (err) {
      $('level-rename-error').textContent = err.message;
    } finally {
      $('level-rename-ok').disabled = false;
    }
  });
  $('level-rename-cancel').onclick = () => $('level-rename').close();

  function remove(item) {
    root.Editor.openDialog({
      title: '刪除線上關卡',
      text: `要從線上刪除「${item.level.name}」嗎？其他人會無法再玩到它，你瀏覽器裡的關卡不受影響。`,
      ok: '刪除',
      onOk: async () => {
        $('dialog-ok').disabled = true;
        try {
          await api('DELETE', `/${item.id}`);
          root.Editor.unlink(item.id);
          $('dialog').close();
          root.App.toast('已刪除線上關卡。');
          load();
        } catch (err) {
          $('dialog-error').textContent = err.message;
        } finally {
          $('dialog-ok').disabled = false;
        }
      },
    });
  }

  // ---------- 發布 ----------

  let entry = null; // 等著發布的 { level, moves, imported }

  /** 剛通關的設計可以發布；moves 是這次通關的紀錄，後端會重播一次。imported 表示步驟是匯入的，不是親手走的。 */
  function publish(level, moves, imported = false) {
    if (moves.length > E.MAX_MOVES * 2) return root.App.toast(`這次走了超過 ${E.MAX_MOVES} 步，請用更少的步數通關再發布。`);
    entry = { level, moves, imported };
    $('publish-title').textContent = level.onlineId ? '更新線上關卡' : '發布關卡';
    $('publish-ok').textContent = level.onlineId ? '更新' : '發布';
    $('publish-name').value = level.name;
    $('publish-author').value = level.maker || author.name;
    $('publish-main').checked = level.category === 'main';
    $('publish-ai').checked = level.category === 'ai';
    $('publish-key').value = '';
    publishStars.set(level.difficulty);
    showKey();
    $('publish-error').textContent = '';
    $('publish').showModal();
    $(level.name ? 'publish-author' : 'publish-name').focus();
  }

  /** 題庫只能選一個；都沒勾就是社群題庫。主線要密碼。 */
  const picked = () => ($('publish-main').checked ? 'main' : $('publish-ai').checked ? 'ai' : 'community');
  function showKey() {
    $('publish-key-row').hidden = picked() !== 'main';
    $('publish-key').required = picked() === 'main';
  }
  for (const [id, other] of [['publish-main', 'publish-ai'], ['publish-ai', 'publish-main']]) {
    $(id).onchange = () => {
      if ($(id).checked) $(other).checked = false;
      showKey();
    };
  }

  async function send(e) {
    e.preventDefault();
    const { moves, imported } = entry;
    const { onlineId, category: _c, proof: _p, maker, difficulty: _d, ...level } = entry.level;
    const category = picked();
    const difficulty = publishStars.get();
    level.name = $('publish-name').value.trim();
    const name = $('publish-author').value.trim();
    const body = { level, author: name, moves, category, difficulty, ...(category === 'main' && { mainKey: $('publish-key').value }) };
    $('publish-ok').disabled = true;
    $('publish-error').textContent = '';
    try {
      if (name !== maker) author.name = name; // 匯入檔案附的作者名字不是使用者的暱稱
      saveAuthor(); // 先存金鑰再送出，才不會發布成功卻認不出作者
      const create = () => api('POST', '', body);
      const { id } = await (onlineId
        ? api('PUT', `/${onlineId}`, body).catch((err) => { if (err.status === 404) return create(); throw err; }) // 線上版已刪除
        : create());
      if (imported) root.Cleared.markImported(level);
      root.Editor.published(id, level.name, category, difficulty);
      $('publish').close();
      tab = category;
      root.App.setMode('online');
      root.App.toast(onlineId === id ? '線上關卡已更新。' : `已發布到「${CATEGORIES[category]}」，其他玩家可以玩到了。`);
    } catch (err) {
      $('publish-error').textContent = err.message;
    } finally {
      $('publish-ok').disabled = false;
    }
  }

  $('publish-form').addEventListener('submit', send);
  $('publish-cancel').onclick = () => $('publish').close();
  $('online-tabs').append(...Object.entries(TABS).map(([id, name]) => {
    const b = button(name, () => { tab = id; load(); });
    b.dataset.tab = id;
    return b;
  }));
  $('online-more').onclick = () => load(true);
  $('online-retry').onclick = () => load();

  root.Online = { available, OFFLINE, request, saveAuthor, load, openLink, copyLink, publish, stars, resultOf, giveUp, submit };
})(self);
