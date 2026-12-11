const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);

const has = (n) => !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(n);

if (!has('push_subscriptions')) {
  db.exec(`
    CREATE TABLE push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL DEFAULT 1,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE (restaurant_id, endpoint)
    )
  `);
  db.exec('CREATE INDEX idx_push_user ON push_subscriptions(restaurant_id, user_id)');
  db.exec('CREATE INDEX idx_push_role ON push_subscriptions(restaurant_id, role)');
  console.log('OK: tabella push_subscriptions + indici');
} else console.log('OK: push_subscriptions gia presente');

console.log('DB:', DB_FILE);
db.close();
