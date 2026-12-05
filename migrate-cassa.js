const path = require('path');
const Database = require('better-sqlite3');
const db = new Database(path.join(__dirname, 'pizzeria.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL,
    method TEXT NOT NULL CHECK(method IN ('contanti','carta','satispay','altro')),
    paid_at TEXT NOT NULL DEFAULT (datetime('now')),
    cashier_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    shift_id INTEGER REFERENCES cash_shifts(id) ON DELETE SET NULL,
    notes TEXT
  );

  CREATE TABLE IF NOT EXISTS cash_shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    opened_by_user_id INTEGER NOT NULL REFERENCES users(id),
    opened_at TEXT NOT NULL DEFAULT (datetime('now')),
    closed_at TEXT,
    opening_float_cents INTEGER NOT NULL DEFAULT 0,
    declared_cash_cents INTEGER,
    expected_cash_cents INTEGER,
    difference_cents INTEGER,
    status TEXT NOT NULL DEFAULT 'aperto' CHECK(status IN ('aperto','chiuso')),
    notes TEXT
  );
`);

const orderCols = db.prepare(`PRAGMA table_info(orders)`).all();
if (!orderCols.some(c => c.name === 'payment_status')) {
  db.exec(`ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'non_pagato' CHECK(payment_status IN ('non_pagato','pagato','parziale','rimborsato'))`);
  console.log('✅ Colonna payment_status aggiunta a orders.');
}

console.log('✅ Tabelle payments e cash_shifts pronte.');
db.close();
