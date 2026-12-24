-- 比作者更短的解；沒有的話三個都是 NULL。地圖一改就清掉
ALTER TABLE levels ADD COLUMN best_moves TEXT;
ALTER TABLE levels ADD COLUMN best_steps INTEGER;
ALTER TABLE levels ADD COLUMN best_by TEXT; -- player 玩家、ai AI 直播
