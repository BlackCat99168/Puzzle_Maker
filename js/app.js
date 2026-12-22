/* 設計與試玩兩個介面的切換，以及共用的鍵盤入口與提示訊息。 */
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

  function setMode(next) {
    if (next === mode) return;
    if (next === 'play') {
      const error = root.HaulingEngine.check(root.Editor.level()).find((i) => i.level === 'error');
      if (error) return toast(`還不能試玩：${error.text}`);
    }
    mode = next;
    document.body.dataset.mode = mode;
    $('design').hidden = mode !== 'design';
    $('play').hidden = mode !== 'play';
    for (const m of ['design', 'play']) $(`mode-${m}`).setAttribute('aria-pressed', m === mode);
    document.activeElement?.blur();
    root.scrollTo(0, 0);
    if (mode === 'play') root.Play.open(root.Editor.level());
    else root.Editor.render();
  }

  $('mode-design').onclick = () => setMode('design');
  $('mode-play').onclick = () => setMode('play');
  document.addEventListener('keydown', (e) => {
    if ($('dialog').open || e.isComposing || e.target.matches('input, textarea')) return;
    (mode === 'design' ? root.Editor : root.Play).onKey(e);
  });

  root.App = { setMode, toast };
  root.Editor.init();
})(self);
