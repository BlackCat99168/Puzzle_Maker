CREATE TABLE levels (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, -- 發布順序，也用來分頁
  id TEXT NOT NULL UNIQUE,               -- 公開的關卡編號
  name TEXT NOT NULL,
  author TEXT NOT NULL,
  author_key TEXT NOT NULL,              -- 作者金鑰的 SHA-256，用來確認誰能修改
  map TEXT NOT NULL,                     -- { floor, objects, fences }
  map_hash TEXT NOT NULL UNIQUE,         -- 擋掉一模一樣的關卡
  moves TEXT NOT NULL,                   -- 作者的通關紀錄；規則改版時可以用來重新驗證
  steps INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX levels_author ON levels (author_key, seq);
