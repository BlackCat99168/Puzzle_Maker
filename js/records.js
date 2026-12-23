/* 直播紀錄：最近 30 天 AI 遊玩的列表，可以篩選、排序、重播，以及管理自己開的房間。後端在 worker/records.mjs。 */
(function (root) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const STATUS = { waiting: '等待 AI 開始', playing: '進行中', won: '通關', stopped: '中途停止', ended: '次數用完' };
  const filters = $('records-filters');
  let tab = 'public';
  let next = null; // 下一頁
  let loads = 0; // 只採用最後一次載入的結果

  const api = (path, method, body) => root.Online.request(`/api/rooms${path}`, method, body);

  function button(text, action, className = '') {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.className = className;
    b.onclick = action;
    return b;
  }

  function cell(label, content, className = '') {
    const td = document.createElement('td');
    if (label) td.dataset.label = label;
    td.className = className;
    td.append(content);
    return td;
  }

  function row(item) {
    const tr = document.createElement('tr');
    const { status, time, actions } = item;
    const model = cell('模型', item.model || '－');
    if (item.model !== item.aiModel) {
      const note = document.createElement('small');
      note.textContent = `使用者更正，AI 填的是 ${item.aiModel}`;
      model.append(note);
    }
    const result = document.createElement('span');
    result.textContent = STATUS[status];
    result.className = status === 'playing' ? 'live' : status;
    const date = new Date(item.createdAt).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
    tr.append(
      cell('關卡', button(item.level.name, () => root.App.watch(item.id), 'link'), 'wide'),
      model,
      cell('結果', result),
      cell('步數', String(item.steps)),
      cell('操作', String(actions)),
      cell('無效', String(item.misses)),
      cell('總時間', time === null ? '－' : root.Watch.clock(time)),
      cell('平均每次操作', time === null || !actions || status === 'playing' ? '－' : `${(time / actions / 1000).toFixed(1)} 秒`),
      cell('日期', date),
    );
    const tools = document.createElement('div');
    tools.className = 'row';
    if (item.mine && tab === 'mine') {
      if (item.model) tools.append(button('更正', () => rename(item)));
      const share = button(item.public ? '改為不公開' : '公開', async () => {
        share.disabled = true;
        try {
          await api(`/${item.id}`, 'PATCH', { public: !item.public });
          root.App.toast(item.public ? '已從公開紀錄移除。' : '已公開到直播紀錄。');
          load();
        } catch (err) {
          share.disabled = false;
          root.App.toast(err.message);
        }
      });
      tools.append(share, button('刪除', () => remove(item)));
    }
    tr.append(cell('', tools, 'wide'));
    return tr;
  }

  /** 更新篩選選單，盡量保留原本選的項目。 */
  function fill(name, items) {
    const select = filters.elements[name];
    const { value } = select;
    select.replaceChildren(new Option('全部', ''), ...items.map(([v, text]) => new Option(text, v)));
    select.value = items.some(([v]) => v === value) ? value : '';
    return select.value === value;
  }

  async function load({ more = false, facets = true } = {}) {
    const ticket = ++loads;
    const list = $('records-list');
    if (!more) list.replaceChildren();
    $('records-more').hidden = true;
    $('records-status').textContent = '載入中…';
    for (const b of $('records-tabs').children) b.setAttribute('aria-pressed', b.dataset.tab === tab);
    try {
      const query = new URLSearchParams([...new FormData(filters)].filter(([, v]) => v));
      if (tab === 'mine') query.set('mine', 1);
      if (more) query.set('page', next);
      if (facets && !more) query.set('facets', 1);
      const data = await api(`?${query}`);
      if (ticket !== loads) return;
      if (data.levels) {
        const kept = [fill('level', data.levels.map((l) => [l.hash, l.name])), fill('model', data.models.map((m) => [m, m]))];
        if (kept.includes(false)) return load({ facets: false }); // 選的項目已經不在了，改看全部
      }
      list.append(...data.records.map(row));
      next = data.next;
      $('records-more').hidden = next === null;
      const filtered = ['level', 'model', 'result'].some((name) => filters.elements[name].value);
      $('records-status').textContent = list.children.length ? '' : filtered ? '沒有符合的紀錄。'
        : tab === 'mine' ? '你還沒有直播紀錄。在試玩畫面按「讓 AI 玩」就會開始一場。' : '最近 30 天還沒有公開的直播。';
    } catch (err) {
      if (ticket !== loads) return;
      $('records-status').textContent = err.message;
      $('records-more').hidden = !more;
    }
  }

  let renaming = null;

  function rename(item) {
    renaming = item;
    $('rename-model').value = item.model;
    $('rename-original').textContent = `AI 填的是「${item.aiModel}」。更正後兩個名稱都會顯示。`;
    $('rename-error').textContent = '';
    $('rename').showModal();
  }

  $('rename-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('rename-ok').disabled = true;
    try {
      await api(`/${renaming.id}`, 'PATCH', { model: $('rename-model').value });
      $('rename').close();
      load();
    } catch (err) {
      $('rename-error').textContent = err.message;
    } finally {
      $('rename-ok').disabled = false;
    }
  });
  $('rename-cancel').onclick = () => $('rename').close();

  function remove(item) {
    root.Editor.openDialog({
      title: '刪除直播紀錄',
      text: `要刪除「${item.level.name}」的這場直播嗎？觀戰連結會失效，刪除後無法復原。`,
      ok: '刪除',
      onOk: async () => {
        $('dialog-ok').disabled = true;
        try {
          await api(`/${item.id}`, 'DELETE');
          $('dialog').close();
          root.App.toast('已刪除直播紀錄。');
          load();
        } catch (err) {
          $('dialog-error').textContent = err.message;
        } finally {
          $('dialog-ok').disabled = false;
        }
      },
    });
  }

  for (const b of $('records-tabs').children) b.onclick = () => { tab = b.dataset.tab; load(); };
  filters.onchange = () => load({ facets: false });
  $('records-more').onclick = () => load({ more: true });

  root.Records = { load };
})(self);
