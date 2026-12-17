const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);

const has = (n) => !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(n);

if (!has('slot_capacity_overrides')) {
  db.exec(`
    CREATE TABLE slot_capacity_overrides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL DEFAULT 1,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity >= 0),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (restaurant_id, date, time)
    )
  `);
  db.exec('CREATE INDEX idx_slot_overrides_date ON slot_capacity_overrides(restaurant_id, date)');
  console.log('OK: tabella slot_capacity_overrides creata');
} else console.log('OK: slot_capacity_overrides gia presente');

console.log('DB:', DB_FILE);
db.close();
