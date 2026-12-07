// Migration: ricrea tabella users con CHECK corretto (aggiunge 'fattorino').
// SQLite non supporta ALTER TABLE per modificare CHECK, quindi DROP+RECREATE.
// Idempotente: se CHECK già include 'fattorino', non fa nulla.
const path = require('path');
const Database = require('better-sqlite3');

const DB_FILE = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'pizzeria.db');

const db = new Database(DB_FILE);

const roleDef = db.prepare("SELECT sql FROM sqlite_master WHERE name='users'").get().sql;
const hasFattorino = roleDef.includes("'fattorino'");

if (hasFattorino) {
  console.log('✅ CHECK già include fattorino, niente da fare');
  db.close();
  process.exit(0);
}

const beforeCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
console.log('🔧 Migrazione necessaria. Utenti attuali:', beforeCount);

db.pragma('foreign_keys = OFF');

try {
  db.exec('BEGIN');
  db.exec(`
    CREATE TABLE users_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL DEFAULT 1,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'cassa', 'cucina', 'fattorino')),
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL
    )
  `);
  db.exec(`
    INSERT INTO users_new (id, restaurant_id, username, password_hash, role, name, created_at, driver_id)
    SELECT id, restaurant_id, username, password_hash, role, name, created_at, driver_id FROM users
  `);
  db.exec('DROP TABLE users');
  db.exec('ALTER TABLE users_new RENAME TO users');
  db.exec('COMMIT');

  const afterCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  const newDef = db.prepare("SELECT sql FROM sqlite_master WHERE name='users'").get().sql;
  const ok = newDef.includes("'fattorino'");
  console.log('✅ Migrazione completata. Utenti dopo:', afterCount);
  console.log('   CHECK include fattorino:', ok ? '✅' : '❌');
  if (beforeCount !== afterCount) {
    console.error('❌ PERDITA DATI: prima=%d dopo=%d', beforeCount, afterCount);
    db.close();
    process.exit(1);
  }
} catch (e) {
  db.exec('ROLLBACK');
  console.error('❌ ERRORE migration:', e.message);
  db.close();
  process.exit(1);
} finally {
  db.pragma('foreign_keys = ON');
}

console.log('DB:', DB_FILE);
db.close();
