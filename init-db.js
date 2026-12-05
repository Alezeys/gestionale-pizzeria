const fs   = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const SCHEMA_FILE = path.join(__dirname, 'schema.sql');

const dir = path.dirname(DB_FILE);
if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

const db = new Database(DB_FILE);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

// 1. Schema base (se esiste schema.sql, lo applica). È idempotente.
if (fs.existsSync(SCHEMA_FILE)) {
  try {
    db.exec(fs.readFileSync(SCHEMA_FILE, 'utf8'));
  } catch (e) {
    console.warn('⚠️ schema.sql parzialmente applicato:', e.message);
  }
}

// 2. Tutte le tabelle "nuove" (aggiunte dai migrate). IF NOT EXISTS = sicuro anche se già presenti.
db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT,
    expire INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_expire ON sessions(expire);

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

  CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
    direction TEXT NOT NULL CHECK(direction IN ('out','in')),
    phone TEXT NOT NULL,
    template_name TEXT,
    message_text TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    external_id TEXT,
    error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS webhook_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL,
    external_id TEXT NOT NULL,
    payload TEXT,
    processed_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(source, external_id)
  );

  CREATE TABLE IF NOT EXISTS app_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    level TEXT NOT NULL DEFAULT 'info',
    category TEXT NOT NULL,
    message TEXT NOT NULL,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS backup_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    file_path TEXT NOT NULL,
    file_size INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'ok'
  );
`);

// 3. Colonne da aggiungere (idempotenti)
function addColumnIfMissing(table, column, definition) {
  const cols = db.prepare("PRAGMA table_info(" + table + ")").all();
  if (!cols.some(c => c.name === column)) {
    db.exec("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition);
    console.log('  ✅ ' + table + '.' + column + ' aggiunto');
  }
}
addColumnIfMissing('menu_items', 'category_id', 'INTEGER REFERENCES categories(id) ON DELETE SET NULL');
addColumnIfMissing('categories', 'sort_order', 'INTEGER DEFAULT 0');
addColumnIfMissing('ingredients', 'low_stock_threshold', 'INTEGER NOT NULL DEFAULT 1000');
addColumnIfMissing('orders', 'scheduled_for', 'TEXT');
addColumnIfMissing('orders', 'payment_status', "TEXT NOT NULL DEFAULT 'non_pagato' CHECK(payment_status IN ('non_pagato','pagato','parziale','rimborsato'))");
addColumnIfMissing('orders', 'annullato_at', 'TEXT');
addColumnIfMissing('orders', 'annullato_motivo', 'TEXT');
addColumnIfMissing('users', 'driver_id', 'INTEGER REFERENCES drivers(id) ON DELETE SET NULL');

// 4. Migrazione dati old category → category_id (una volta sola, se ancora presente)
const hasOldCategory = db.prepare("PRAGMA table_info(menu_items)").all().some(c => c.name === 'category');
if (hasOldCategory) {
  const oldCats = db.prepare("SELECT DISTINCT category FROM menu_items WHERE category IS NOT NULL AND category != ''").all();
  const insCat = db.prepare("INSERT OR IGNORE INTO categories (restaurant_id, name) VALUES (1, ?)");
  const getCat = db.prepare("SELECT id FROM categories WHERE restaurant_id = 1 AND name = ?");
  const upd = db.prepare("UPDATE menu_items SET category_id = ? WHERE category = ? AND category_id IS NULL");
  db.transaction(() => {
    for (const r of oldCats) {
      insCat.run(r.category);
      const c = getCat.get(r.category);
      if (c) upd.run(c.id, r.category);
    }
  })();
  console.log('  ✅ Migrazione categorie testo → ID completata');
}

// 5. Ordina categorie (solo se sono tutti a 0, altrimenti già fatto)
const needSort = db.prepare("SELECT COUNT(*) AS c FROM categories WHERE sort_order > 0").get().c === 0;
if (needSort) {
  const cats = db.prepare("SELECT id, name FROM categories").all();
  const upd = db.prepare("UPDATE categories SET sort_order = ? WHERE id = ?");
  let order = 0;
  const pizze = cats.find(c => c.name.toLowerCase().includes('pizze'));
  if (pizze) upd.run(order++, pizze.id);
  for (const c of cats) if (!pizze || c.id !== pizze.id) upd.run(order++, c.id);
}

// 6. Settings di default (INSERT OR IGNORE)
const defaults = [
  ['nome_pizzeria', 'Da Mario'],
  ['telefono_pizzeria', ''],
  ['indirizzo_pizzeria', ''],
  ['messaggio_pie_pagina', 'Grazie e a presto! 🍕'],
  ['colore_principale', '#d32f2f'],
  ['colore_secondario', '#ffffff'],
  ['colore_testo', '#222222'],
  ['consegne_attive', '1'],
  ['asporto_attivo', '1'],
  ['al_tavolo_attivo', '0'],
  ['valuta', '€'],
  ['slot_capacity', '10'],
  ['slot_interval_minutes', '15'],
  ['opening_time', '18:00'],
  ['closing_time', '23:30'],
  ['whatsapp_enabled', '0'],
  ['whatsapp_phone_number_id', ''],
  ['whatsapp_access_token', ''],
  ['whatsapp_webhook_verify_token', 'pizzeria-verify-' + Math.random().toString(36).substring(2, 12)],
  ['whatsapp_business_name', '']
];
const insSet = db.prepare("INSERT OR IGNORE INTO settings (restaurant_id, key, value) VALUES (1, ?, ?)");
for (const [k, v] of defaults) insSet.run(k, v);

// 7. Admin di default
const adminExists = db.prepare("SELECT id FROM users WHERE username = 'admin'").get();
if (!adminExists) {
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare("INSERT INTO users (username, password_hash, role, name) VALUES ('admin', ?, 'admin', 'Titolare')").run(hash);
  console.log("  ✅ Utente 'admin' creato (password: admin123 — CAMBIALA!)");
}

// 8. Report finale
console.log('\n📋 Tabelle nel database:');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
for (const t of tables) {
  const c = db.prepare("SELECT COUNT(*) AS c FROM " + t.name).get().c;
  console.log('   - ' + t.name + ' (' + c + ' righe)');
}
console.log('\n✅ Database pronto.\n');
db.close();
