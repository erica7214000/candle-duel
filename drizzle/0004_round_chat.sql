CREATE TABLE IF NOT EXISTS round_chat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    round_id TEXT NOT NULL,
    sender TEXT NOT NULL CHECK (sender IN ('xixi', 'yuan')),
    day INTEGER NOT NULL CHECK (day >= 0),
    body TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    client_id TEXT,
    UNIQUE (round_id, sender, client_id)
);

CREATE INDEX IF NOT EXISTS round_chat_by_round ON round_chat (round_id, id);
