CREATE TABLE daily_rooms (
  day TEXT PRIMARY KEY,                  -- UTC 日期
  opened INTEGER NOT NULL                -- 這天開了幾個 AI 遊玩房間
);
