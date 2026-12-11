CREATE TABLE IF NOT EXISTS review_comments (
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  round_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('duel','solo')),
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id,profile_id,kind,round_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS review_comments_round ON review_comments(user_id,kind,round_id);
