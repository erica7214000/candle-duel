CREATE TABLE IF NOT EXISTS review_likes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  round_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('duel','solo','watch')),
  target TEXT NOT NULL CHECK (target IN ('human','agent')),
  liked_at TEXT NOT NULL,
  agent_read_at TEXT,
  UNIQUE (user_id,profile_id,round_id,kind,target)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS review_likes_inbox ON review_likes(user_id,profile_id,target,agent_read_at,id);
