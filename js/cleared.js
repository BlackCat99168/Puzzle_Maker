/* 記住這個瀏覽器親手通關過哪些關卡，線上關卡的綠框就是看這裡。 */
(function (root) {
  'use strict';
  const E = root.HaulingEngine;
  const STORE = 'puzzle-maker/cleared';
  let maps = {}; // 地圖內容 → 是否親手通關；false 是用匯入的步驟發布、自己還沒玩過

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

  function set(level, byHand) {
    read();
    const key = keyOf(level);
    if (maps[key] === true || maps[key] === byHand) return;
    maps[key] = byHand;
    try {
      localStorage.setItem(STORE, JSON.stringify(maps));
    } catch { /* 同上 */ }
  }

  root.Cleared = {
    mark: (level) => set(level, true),
    /** 用匯入的步驟發布，不算親手通關；之前已經通關過的不受影響。 */
    markImported: (level) => set(level, false),
    /** true、false，或沒有紀錄時的 undefined。 */
    get(level) {
      read();
      return maps[keyOf(level)];
    },
  };
})(self);
