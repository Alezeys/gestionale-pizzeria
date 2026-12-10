const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);

const has = (name) => !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
const colExists = (table, col) => db.prepare('PRAGMA table_info(' + table + ')').all().some(c => c.name === col);

if (!has('zones')) {
  db.exec(`
    CREATE TABLE zones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#1976d2',
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (restaurant_id, name)
    )
  `);
  console.log('OK: tabella zones creata');
} else console.log('OK: zones già presente');

if (!colExists('customers', 'zone_id')) {
  db.exec('ALTER TABLE customers ADD COLUMN zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL');
  console.log('OK: customers.zone_id aggiunto');
} else console.log('OK: customers.zone_id già presente');

if (!colExists('customers', 'latitude')) {
  db.exec('ALTER TABLE customers ADD COLUMN latitude REAL');
  console.log('OK: customers.latitude aggiunto');
}
if (!colExists('customers', 'longitude')) {
  db.exec('ALTER TABLE customers ADD COLUMN longitude REAL');
  console.log('OK: customers.longitude aggiunto');
}

if (!colExists('orders', 'zone_id')) {
  db.exec('ALTER TABLE orders ADD COLUMN zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL');
  console.log('OK: orders.zone_id aggiunto');
} else console.log('OK: orders.zone_id già presente');

if (!colExists('orders', 'delivery_lat')) {
  db.exec('ALTER TABLE orders ADD COLUMN delivery_lat REAL');
  console.log('OK: orders.delivery_lat aggiunto');
}
if (!colExists('orders', 'delivery_lng')) {
  db.exec('ALTER TABLE orders ADD COLUMN delivery_lng REAL');
  console.log('OK: orders.delivery_lng aggiunto');
}

try {
  db.exec('CREATE INDEX IF NOT EXISTS idx_orders_zone_slot ON orders(restaurant_id, zone_id, scheduled_for)');
  console.log('OK: indice orders(zone_id, scheduled_for)');
} catch (e) { console.log('WARN: indice', e.message); }

console.log('DB:', DB_FILE);
db.close();
