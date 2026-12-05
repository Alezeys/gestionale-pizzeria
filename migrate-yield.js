// Migration idempotente: aggiunge yield_percent a ingredients se manca.
const Database = require('better-sqlite3');
const path = require('path');

const DB_FILE = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'pizzeria.db');

const db = new Database(DB_FILE);
const cols = db.prepare("PRAGMA table_info(ingredients)").all();
const hasYield = cols.some(c => c.name === 'yield_percent');

if (hasYield) {
  console.log('✅ yield_percent già presente su ingredients, niente da fare');
} else {
  db.prepare("ALTER TABLE ingredients ADD COLUMN yield_percent INTEGER NOT NULL DEFAULT 100 CHECK (yield_percent BETWEEN 1 AND 100)").run();
  console.log('✅ Colonna yield_percent aggiunta (default 100 = nessuno scarto)');
}

console.log('DB: ' + DB_FILE);
db.close();
