CREATE TABLE IF NOT EXISTS review_note_inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  round_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('duel','solo')),
  updated_at TEXT NOT NULL,
  read_at TEXT,
  UNIQUE(user_id,profile_id,kind,round_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS review_note_unread ON review_note_inbox(user_id,profile_id,read_at,id);
