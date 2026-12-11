CREATE TABLE IF NOT EXISTS solo_sessions (
    slot TEXT PRIMARY KEY NOT NULL,
    revision INTEGER NOT NULL,
    state TEXT NOT NULL
);
