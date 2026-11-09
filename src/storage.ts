import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import {dirname} from 'node:path';
export class Store {
    db: DatabaseSync;
    constructor(path = 'data/bot.sqlite') { if (path !== ':memory:')
        mkdirSync(dirname(path), { recursive: true }); this.db = new DatabaseSync(path); this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS state (id TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, time TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL); CREATE INDEX IF NOT EXISTS events_kind_id ON events(kind,id)'); }
    get<T>(id: string): T | undefined { const row = this.db.prepare('SELECT value FROM state WHERE id=?').get(id); return row ? JSON.parse(String(row.value)) : undefined; }
    put(id: string, value: unknown) { this.db.prepare('INSERT INTO state VALUES (?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').run(id, JSON.stringify(value)); }
    event(kind: string, payload: unknown) { this.db.prepare('INSERT INTO events(time,kind,payload) VALUES (?,?,?)').run(new Date().toISOString(), kind, JSON.stringify(payload)); }
    transaction(fn: () => void) { this.db.exec('BEGIN IMMEDIATE'); try {
        fn();
        this.db.exec('COMMIT');
    }
    catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
    } }
    close() { this.db.close(); }
}
