import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

// The game needs a small D1-compatible interface. Batch work deliberately runs
// synchronously inside one transaction so other HTTP requests cannot interleave.
export function openDatabase(filename) {
  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
    const journal = JSON.parse(readFileSync(new URL('./drizzle/meta/_journal.json', import.meta.url), 'utf8'));
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('CREATE TABLE IF NOT EXISTS local_migrations (tag TEXT PRIMARY KEY)');
      const applied = db.prepare('SELECT 1 FROM local_migrations WHERE tag=?');
      const record = db.prepare('INSERT INTO local_migrations(tag) VALUES (?)');
      for (const {tag} of journal.entries) {
        if (applied.get(tag)) continue;
        db.exec(readFileSync(new URL(`./drizzle/${tag}.sql`, import.meta.url), 'utf8'));
        record.run(tag);
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  } catch (error) { db.close(); throw error; }
  const wrap = (query, args = []) => ({
    bind(...values) { return wrap(query, values); },
    first(column) { const row = db.prepare(query).get(...args); return column === undefined ? row ?? null : row?.[column] ?? null; },
    all() { return {results:db.prepare(query).all(...args)}; },
    run() { return {meta:{changes:Number(db.prepare(query).run(...args).changes)}}; },
    execute() { return /^\s*(SELECT|WITH|PRAGMA)\b/i.test(query) ? this.all() : this.run(); }
  });
  return {
    prepare: wrap,
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try { const result = statements.map(statement => statement.execute()); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    close() { db.close(); }
  };
}
