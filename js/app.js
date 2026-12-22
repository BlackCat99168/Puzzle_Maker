/* 設計、試玩與線上關卡的切換，以及共用的鍵盤入口與提示訊息。 */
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
    for (const m of ['design', 'play', 'online']) {
      $(m).hidden = m !== mode;
      $(`mode-${m}`).setAttribute('aria-pressed', m === tab);
    }
    document.activeElement?.blur();
    root.scrollTo(0, 0);
  }

  /** 網址的 #level=編號 就是分享連結，只有在玩線上關卡時才留著。 */
  function setLink(id) {
    const hash = id ? `#level=${id}` : '';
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
    setLink(null);
    show(next, next);
    if (mode === 'play') root.Play.open(root.Editor.level());
    else if (mode === 'online') root.Online.load();
    else root.Editor.render();
  }

  function playOnline(item) {
    visiting = true;
    setLink(item.id);
    show('play', 'online');
    root.Play.open(item.level, item);
  }

  function followLink() {
    const id = /^#level=([\w-]+)$/.exec(location.hash)?.[1];
    if (id) root.Online.openLink(id);
  }

  $('mode-design').onclick = () => setMode('design');
  $('mode-play').onclick = () => setMode('play');
  $('mode-online').onclick = () => setMode('online');
  root.addEventListener('hashchange', followLink);
  document.addEventListener('keydown', (e) => {
    if (mode === 'online' || document.querySelector('dialog[open]') || e.isComposing || e.target.matches('input, textarea')) return;
    (mode === 'design' ? root.Editor : root.Play).onKey(e);
  });

  root.App = { setMode, playOnline, toast };
  root.Editor.init();
  followLink();
})(self);
