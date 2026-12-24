/* 設計、試玩、線上關卡、觀戰與直播紀錄的切換，以及共用的鍵盤入口與提示訊息。 */
(function (root) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let mode = 'design';
  let toastTimer = 0;

  function toast(text) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
  }

  function show(next, tab) {
    mode = next;
    document.body.dataset.mode = mode;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).getPropertyValue('--panel').trim()); // 安裝後的狀態列跟著標題列變色
    if (mode !== 'watch') root.Watch.close();
    if (mode !== 'play') root.Play.pause();
    $('watch').hidden = mode !== 'watch';
    for (const m of ['design', 'play', 'online', 'records']) {
      $(m).hidden = m !== mode;
      $(`mode-${m}`).setAttribute('aria-pressed', m === tab);
    }
    document.activeElement?.blur();
    root.scrollTo(0, 0);
  }

  /** 網址的 #level=編號 是關卡的分享連結，#watch=編號 是觀戰連結，離開那個畫面就拿掉。 */
  function setLink(hash) {
    if (location.hash !== hash) history.replaceState(null, '', hash || location.pathname + location.search);
  }

  /** 目前是不是在玩別人發布的關卡（而不是試玩自己的設計）。 */
  let visiting = false;

  function setMode(next) {
    if (next === mode && !visiting) return;
    if (next === 'play') {
      const error = root.HaulingEngine.check(root.Editor.level()).find((i) => i.level === 'error');
      if (error) return toast(`還不能試玩：${error.text}`);
    }
    visiting = false;
    setLink('');
    show(next, next);
    if (mode === 'play') root.Play.open(root.Editor.level());
    else if (mode === 'online') root.Online.load();
    else if (mode === 'records') root.Records.load();
    else root.Editor.render();
  }

  function playOnline(item) {
    visiting = true;
    setLink(`#level=${item.id}`);
    show('play', 'online');
    root.Play.open(item.level, item);
  }

  function watch(id) {
    visiting = false;
    setLink(`#watch=${id}`);
    show('watch', null);
    root.Watch.open(id);
  }

  function followLink() {
    const room = /^#watch=([0-9a-f]{16})$/.exec(location.hash)?.[1];
    if (room) return watch(room);
    const id = /^#level=([\w-]+)$/.exec(location.hash)?.[1];
    if (id) root.Online.openLink(id);
  }

  $('mode-design').onclick = () => setMode('design');
  $('mode-play').onclick = () => setMode('play');
  $('mode-online').onclick = () => setMode('online');
  $('mode-records').onclick = () => setMode('records');
  root.addEventListener('hashchange', followLink);
  document.addEventListener('keydown', (e) => {
    if (!['design', 'play'].includes(mode) || document.querySelector('dialog[open]') || e.isComposing || e.target.matches('input, textarea')) return;
    (mode === 'design' ? root.Editor : root.Play).onKey(e);
  });

  root.App = { setMode, playOnline, watch, toast };
  root.Editor.init();
  followLink();
})(self);
