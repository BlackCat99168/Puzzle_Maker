ALTER TABLE levels ADD COLUMN category TEXT NOT NULL DEFAULT 'community'; -- main 主線、community 社群題庫、ai AI 題庫
CREATE INDEX levels_category ON levels (category, seq);
CREATE TABLE daily (
  day TEXT PRIMARY KEY,                  -- UTC 日期
  published INTEGER NOT NULL             -- 這天發布了幾關，刪掉的也算
);
