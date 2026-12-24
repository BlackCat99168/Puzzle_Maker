/* 記住這個瀏覽器通關過或看過解答的關卡，線上關卡的綠框、黃框和紅框就是看這裡。 */
(function (root) {
  'use strict';
  const E = root.HaulingEngine;
  const STORE = 'puzzle-maker/cleared';
  // 地圖內容 → true 親手通關、'failed' 看了解答還沒通關、'helped' 看過解答之後通關、
  // false 用匯入的步驟發布，自己還沒玩過
  let maps = {};

  // 用內容而不是編號辨認：發布前的試玩也算數，作者改了地圖就要重新通關，只改名稱不受影響。
  function keyOf(level) {
    const { objects, floor, fences } = E.parseLevel(level);
    return JSON.stringify([objects, floor, fences]);
  }

  /** 每次都重讀，其他分頁剛通關的才不會漏掉或被蓋掉。 */
  function read() {
    try {
      maps = { ...maps, ...JSON.parse(localStorage.getItem(STORE)) };
    } catch { /* 存檔損壞或瀏覽器不允許儲存：只記到關掉頁面為止 */ }
  }

  function update(level, change) {
    read();
    const key = keyOf(level);
    const next = change(maps[key]);
    if (next === maps[key]) return;
    maps[key] = next;
    try {
      localStorage.setItem(STORE, JSON.stringify(maps));
    } catch { /* 同上 */ }
  }

  root.Cleared = {
    /** 親手通關了。 */
    mark: (level) => update(level, (old) => (old === 'failed' || old === 'helped' ? 'helped' : true)),
    /** 用匯入的步驟發布，不算親手通關；之前的紀錄不受影響。 */
    markImported: (level) => update(level, (old) => old ?? false),
    /** 放棄並看了解答；之前已經通關過的不受影響。 */
    giveUp: (level) => update(level, (old) => (old === true || old === 'helped' ? old : 'failed')),
    /** 沒有紀錄時是 undefined，其他見 maps。 */
    get(level) {
      read();
      return maps[keyOf(level)];
    },
  };
})(self);
