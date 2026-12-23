CREATE TABLE rooms (                     -- 直播紀錄的列表；完整的步驟在各房間的 Durable Object 裡
  id TEXT PRIMARY KEY,
  owner TEXT,                            -- 開房瀏覽器的作者金鑰（SHA-256），用來確認誰能管理
  public INTEGER NOT NULL,               -- 1 會出現在公開紀錄
  level_name TEXT NOT NULL,
  level_hash TEXT NOT NULL,              -- 相同的地圖有相同的值，用來比較同一關
  model TEXT NOT NULL DEFAULT '',        -- 顯示的模型名稱
  ai_model TEXT NOT NULL DEFAULT '',     -- AI 自己填的；和 model 不同代表使用者更正過
  status TEXT NOT NULL DEFAULT 'waiting', -- waiting、playing、lost、won、ended
  steps INTEGER NOT NULL DEFAULT 0,
  actions INTEGER NOT NULL DEFAULT 0,    -- 成功的操作，包含復原和重新開始
  misses INTEGER NOT NULL DEFAULT 0,     -- 走不動或看不懂的操作
  created_at INTEGER NOT NULL,
  ready_at INTEGER,                      -- 給出地圖的時間；沒有就是還沒開始
  last_at INTEGER NOT NULL               -- 最後一次操作的時間
);
CREATE INDEX rooms_public ON rooms (public, created_at);
CREATE INDEX rooms_owner ON rooms (owner, created_at);
