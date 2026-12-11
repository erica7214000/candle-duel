ALTER TABLE round_chat ADD COLUMN phase TEXT NOT NULL DEFAULT 'play' CHECK (phase IN ('play', 'postgame'));
ALTER TABLE round_chat ADD COLUMN agent_read_at TEXT;
CREATE INDEX IF NOT EXISTS round_chat_unread_postgame ON round_chat (id) WHERE phase = 'postgame' AND sender = 'xixi' AND agent_read_at IS NULL;
-- Keep previously sent ordinary messages and recognize those sent after settlement.
UPDATE round_chat SET phase = 'postgame'
WHERE EXISTS (SELECT 1 FROM replays r WHERE r.id = round_chat.round_id AND r.kind = 'duel' AND r.completed_at IS NOT NULL AND round_chat.sent_at >= r.completed_at)
   OR EXISTS (SELECT 1 FROM solo_session_history h WHERE h.id = round_chat.round_id AND round_chat.sent_at >= h.completed_at);
-- Preserve legacy award-card notes in the only visible chat timeline. There was
-- no note timestamp in that format, so use the round settlement time.
INSERT OR IGNORE INTO round_chat (round_id, sender, day, body, sent_at, client_id, phase)
SELECT id, 'xixi', COALESCE(json_array_length(state, '$.seats.xixi.history'), 0), json_extract(state, '$.postgame.xixi'),
       COALESCE(completed_at, '1970-01-01T00:00:00Z'), 'legacy-award-xixi', 'postgame'
FROM replays WHERE kind = 'duel' AND json_type(state, '$.postgame.xixi') = 'text' AND length(trim(json_extract(state, '$.postgame.xixi'))) > 0;
INSERT OR IGNORE INTO round_chat (round_id, sender, day, body, sent_at, client_id, phase)
SELECT id, 'yuan', COALESCE(json_array_length(state, '$.seats.yuan.history'), 0), json_extract(state, '$.postgame.yuan'),
       COALESCE(completed_at, '1970-01-01T00:00:00Z'), 'legacy-award-yuan', 'postgame'
FROM replays WHERE kind = 'duel' AND json_type(state, '$.postgame.yuan') = 'text' AND length(trim(json_extract(state, '$.postgame.yuan'))) > 0;
