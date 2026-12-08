const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);
const cols = db.prepare('PRAGMA table_info(menu_items)').all();
if (!cols.some(c => c.name === 'allergens')) {
  db.exec("ALTER TABLE menu_items ADD COLUMN allergens TEXT");
  console.log('✅ Colonna allergens aggiunta a menu_items');
} else {
  console.log('✅ allergens già presente');
}
db.close();
