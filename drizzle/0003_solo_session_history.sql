CREATE TABLE IF NOT EXISTS solo_session_history (
    slot TEXT NOT NULL,
    id TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    state TEXT NOT NULL,
    PRIMARY KEY (slot, id)
);

CREATE INDEX IF NOT EXISTS solo_session_history_by_date
ON solo_session_history (slot, completed_at DESC, id DESC);
