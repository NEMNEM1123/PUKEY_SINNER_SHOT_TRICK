CREATE TABLE users (
  id TEXT PRIMARY KEY,
  nickname TEXT UNIQUE NOT NULL,
  pw_hash TEXT NOT NULL,          -- SHA-256(salt + 비밀번호)
  salt TEXT NOT NULL,
  avatar TEXT DEFAULT 'dante',
  created_at INTEGER NOT NULL
);

CREATE TABLE ratings (
  user_id TEXT NOT NULL,
  season INTEGER NOT NULL,
  elo INTEGER NOT NULL DEFAULT 1000,
  rank_points INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  placement_left INTEGER NOT NULL DEFAULT 5,
  PRIMARY KEY (user_id, season)
);

CREATE TABLE matches (
  id TEXT PRIMARY KEY,
  season INTEGER NOT NULL,
  p1 TEXT NOT NULL,
  p2 TEXT NOT NULL,
  winner TEXT,
  score TEXT,                     -- 예: "3-1"
  overkills INTEGER DEFAULT 0,
  ended_reason TEXT,              -- normal / forfeit / disconnect
  created_at INTEGER NOT NULL
);

CREATE TABLE story_saves (
  user_id TEXT PRIMARY KEY,
  data TEXT NOT NULL,             -- 메타 저장 JSON (레벨, 엔케팔린, 해금, 엔딩)
  updated_at INTEGER NOT NULL
);

-- 로그인 유지용. 토큰 원문은 저장하지 않는다.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_ratings_season_points ON ratings (season, rank_points DESC);
