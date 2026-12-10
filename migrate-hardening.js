const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);
db.pragma('foreign_keys = ON');

// Tabella per idempotency webhook WhatsApp (message_id unique)
db.exec(`
  CREATE TABLE IF NOT EXISTS webhook_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL,
    external_id TEXT NOT NULL,
    payload TEXT,
    processed_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(source, external_id)
  );
`);

// Tabella di log applicativo
db.exec(`
  CREATE TABLE IF NOT EXISTS app_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    level TEXT NOT NULL DEFAULT 'info',
    category TEXT NOT NULL,
    message TEXT NOT NULL,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Tabella backup metadata
db.exec(`
  CREATE TABLE IF NOT EXISTS backup_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    file_path TEXT NOT NULL,
    file_size INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'ok'
  );
`);

// Aggiungi colonna annullato_at agli ordini se manca
const orderCols = db.prepare(`PRAGMA table_info(orders)`).all();
if (!orderCols.some(c => c.name === 'annullato_at')) {
  db.exec(`ALTER TABLE orders ADD COLUMN annullato_at TEXT`);
  console.log('✅ Colonna annullato_at aggiunta a orders.');
}
if (!orderCols.some(c => c.name === 'annullato_motivo')) {
  db.exec(`ALTER TABLE orders ADD COLUMN annullato_motivo TEXT`);
  console.log('✅ Colonna annullato_motivo aggiunta a orders.');
}

console.log('✅ Tabelle webhook_events, app_logs, backup_log pronte.');
db.close();
