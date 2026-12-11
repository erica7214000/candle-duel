CREATE TABLE IF NOT EXISTS solo_round (
    slot INTEGER PRIMARY KEY CHECK (slot = 1),
    revision INTEGER NOT NULL,
    state TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS replays (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    completed_at TEXT,
    gain REAL NOT NULL,
    traded INTEGER NOT NULL,
    instrument TEXT NOT NULL,
    symbol TEXT NOT NULL,
    first_day TEXT NOT NULL,
    last_day TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS replays_by_kind_and_date ON replays (kind, completed_at DESC);
