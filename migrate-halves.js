const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);

const cols = db.prepare('PRAGMA table_info(order_items)').all();
if (!cols.some(c => c.name === 'second_menu_item_id')) {
  db.exec("ALTER TABLE order_items ADD COLUMN second_menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE RESTRICT");
  console.log('✅ Colonna second_menu_item_id aggiunta a order_items');
} else {
  console.log('✅ second_menu_item_id già presente');
}

const modCols = db.prepare('PRAGMA table_info(order_item_modifiers)').all();
if (!modCols.some(c => c.name === 'half')) {
  db.exec("ALTER TABLE order_item_modifiers ADD COLUMN half TEXT NOT NULL DEFAULT 'whole' CHECK (half IN ('whole','first','second'))");
  console.log('✅ Colonna half aggiunta a order_item_modifiers');
} else {
  console.log('✅ half già presente');
}

console.log('DB:', DB_FILE);
db.close();
