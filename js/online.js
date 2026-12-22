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
  let mine = false; // 只看我發布的
  let next = null; // 下一頁的位置
  let request = 0; // 只採用最後一次載入的結果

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

  async function api(method, path, body) {
    if (!available) throw new Error(OFFLINE);
    let res;
    let data;
    try {
      res = await fetch(`/api/levels${path}`, {
        method,
        headers: { 'X-Author-Key': author.key, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
      });
      data = await res.json();
    } catch {
      throw new Error('連不到線上關卡，請檢查網路後再試一次。');
    }
    if (!res.ok) throw Object.assign(new Error(data.error || '伺服器發生問題，請稍後再試。'), { status: res.status });
    return data;
  }

  const clean = (item) => ({ ...item, level: E.parseLevel(item.level) });
  const linkTo = (id) => `${location.origin}${location.pathname}#level=${id}`;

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
    info.textContent = `${item.author}・${new Date(item.createdAt).toLocaleDateString('zh-TW')}`;
    open.append(map, name, info);
    li.append(open);
    if (item.mine) {
      const row = document.createElement('div');
      row.className = 'row';
      row.append(button('修改', () => edit(item)), button('刪除', () => remove(item)));
      li.append(row);
    }
    return li;
  }

  async function load(more = false) {
    const ticket = ++request;
    const list = $('online-levels');
    if (!more) list.replaceChildren();
    $('online-more').hidden = true;
    $('online-retry').hidden = true;
    $('online-status').textContent = '載入中…';
    for (const [id, on] of [['online-all', !mine], ['online-mine', mine]]) $(id).setAttribute('aria-pressed', on);
    try {
      const query = new URLSearchParams({ ...(mine && { mine: 1 }), ...(more && { before: next }) });
      const data = await api('GET', `?${query}`);
      if (ticket !== request) return;
      list.append(...data.levels.map((l) => card(clean(l))));
      next = data.next;
      $('online-more').hidden = next === null;
      $('online-status').textContent = list.children.length ? ''
        : mine ? '你還沒有發布關卡。在設計介面按「發布」，通關一次就能上傳。' : '還沒有人發布關卡，來當第一個吧。';
    } catch (err) {
      if (ticket !== request) return;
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

  let entry = null; // 等著發布的 { level, moves }

  /** 剛通關的設計可以發布；moves 是這次通關的紀錄，後端會重播一次。 */
  function publish(level, moves) {
    if (moves.length > E.MAX_MOVES * 2) return root.App.toast(`這次走了超過 ${E.MAX_MOVES} 步，請用更少的步數通關再發布。`);
    entry = { level, moves };
    $('publish-title').textContent = level.onlineId ? '更新線上關卡' : '發布關卡';
    $('publish-ok').textContent = level.onlineId ? '更新' : '發布';
    $('publish-name').value = level.name;
    $('publish-author').value = author.name;
    $('publish-error').textContent = '';
    $('publish').showModal();
    $(level.name ? 'publish-author' : 'publish-name').focus();
  }

  async function send(e) {
    e.preventDefault();
    const { moves } = entry;
    const { onlineId, ...level } = entry.level;
    level.name = $('publish-name').value.trim();
    const name = $('publish-author').value.trim();
    const body = { level, author: name, moves };
    $('publish-ok').disabled = true;
    $('publish-error').textContent = '';
    try {
      author.name = name;
      saveAuthor(); // 先存金鑰再送出，才不會發布成功卻認不出作者
      const create = () => api('POST', '', body);
      const { id } = await (onlineId
        ? api('PUT', `/${onlineId}`, body).catch((err) => { if (err.status === 404) return create(); throw err; }) // 線上版已刪除
        : create());
      root.Editor.published(id, level.name);
      $('publish').close();
      mine = false;
      root.App.setMode('online');
      root.App.toast(onlineId === id ? '線上關卡已更新。' : '發布成功，其他玩家可以玩到了。');
    } catch (err) {
      $('publish-error').textContent = err.message;
    } finally {
      $('publish-ok').disabled = false;
    }
  }

  $('publish-form').addEventListener('submit', send);
  $('publish-cancel').onclick = () => $('publish').close();
  $('online-all').onclick = () => { mine = false; load(); };
  $('online-mine').onclick = () => { mine = true; load(); };
  $('online-more').onclick = () => load(true);
  $('online-retry').onclick = () => load();

  root.Online = { available, OFFLINE, load, openLink, copyLink, publish };
})(self);
