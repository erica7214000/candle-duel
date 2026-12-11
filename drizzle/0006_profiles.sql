CREATE TABLE IF NOT EXISTS family_settings (
  user_id TEXT PRIMARY KEY NOT NULL,
  human_name TEXT NOT NULL,
  legacy INTEGER NOT NULL DEFAULT 0 CHECK (legacy IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS family_legacy_owner ON family_settings (legacy) WHERE legacy = 1;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS agent_profiles (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id,id),
  UNIQUE (user_id,name)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS profile_games (
  slot TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL,
  state TEXT NOT NULL
);
--> statement-breakpoint
ALTER TABLE replays ADD COLUMN scope TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS replays_by_scope_kind_date ON replays (scope,kind,completed_at DESC,id DESC);
