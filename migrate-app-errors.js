const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);
const has = !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='app_errors'").get();
if (!has) {
  db.exec(`
    CREATE TABLE app_errors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL DEFAULT 1,
      level TEXT NOT NULL DEFAULT 'error',
      source TEXT,
      message TEXT NOT NULL,
      stack TEXT,
      context TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  db.exec('CREATE INDEX idx_app_errors_created ON app_errors(created_at DESC)');
  console.log('✅ Tabella app_errors creata');
} else console.log('✅ app_errors già presente');
console.log('DB:', DB_FILE);
db.close();
