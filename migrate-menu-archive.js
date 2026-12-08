const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);
const cols = db.prepare('PRAGMA table_info(menu_items)').all();
if (!cols.some(c => c.name === 'is_archived')) {
  db.exec("ALTER TABLE menu_items ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1))");
  console.log('✅ Colonna is_archived aggiunta a menu_items');
} else {
  console.log('✅ is_archived già presente');
}
console.log('DB:', DB_FILE);
db.close();
