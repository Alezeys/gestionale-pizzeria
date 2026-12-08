// Migration: tabella menu_item_sizes (4 formati per pizza) + colonna size su order_items.
const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);

const t = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='menu_item_sizes'").get();
if (!t) {
  db.exec(`
    CREATE TABLE menu_item_sizes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL DEFAULT 1,
      menu_item_id INTEGER NOT NULL,
      size TEXT NOT NULL CHECK (size IN ('baby', 'normale', 'maxi', 'teglia')),
      price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
      is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
      FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE,
      UNIQUE (menu_item_id, size)
    )
  `);
  console.log('✅ Tabella menu_item_sizes creata');
} else {
  console.log('✅ Tabella menu_item_sizes già presente');
}

const cols = db.prepare('PRAGMA table_info(order_items)').all();
if (!cols.some(c => c.name === 'size')) {
  db.exec("ALTER TABLE order_items ADD COLUMN size TEXT NOT NULL DEFAULT 'normale'");
  console.log('✅ Colonna size aggiunta a order_items');
} else {
  console.log('✅ Colonna size già presente');
}

const items = db.prepare('SELECT id, price_cents FROM menu_items').all();
let created = 0;
for (const item of items) {
  const ex = db.prepare("SELECT id FROM menu_item_sizes WHERE menu_item_id = ? AND size = 'normale'").get(item.id);
  if (!ex) {
    db.prepare("INSERT INTO menu_item_sizes (restaurant_id, menu_item_id, size, price_cents) VALUES (1, ?, 'normale', ?)").run(item.id, item.price_cents);
    created++;
  }
}
console.log(`✅ Create ${created} righe 'normale' per menu_items esistenti`);
console.log('DB:', DB_FILE);
db.close();
