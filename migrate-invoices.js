const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);

const has = (name) => !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);

if (!has('suppliers')) {
  db.exec(`
    CREATE TABLE suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      vat_number TEXT,
      tax_code TEXT,
      address TEXT,
      phone TEXT,
      email TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (restaurant_id, name)
    )
  `);
  console.log('✅ Tabella suppliers creata');
} else console.log('✅ suppliers già presente');

if (!has('invoices')) {
  db.exec(`
    CREATE TABLE invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL DEFAULT 1,
      supplier_id INTEGER NOT NULL,
      invoice_number TEXT NOT NULL,
      invoice_date TEXT NOT NULL,
      due_date TEXT,
      total_imponibile_cents INTEGER NOT NULL DEFAULT 0,
      total_iva_cents INTEGER NOT NULL DEFAULT 0,
      total_cents INTEGER NOT NULL DEFAULT 0,
      is_paid INTEGER NOT NULL DEFAULT 0 CHECK (is_paid IN (0,1)),
      paid_at TEXT,
      paid_method TEXT CHECK (paid_method IS NULL OR paid_method IN ('contanti','bonifico','assegno','carta')),
      pdf_path TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
      UNIQUE (restaurant_id, supplier_id, invoice_number)
    )
  `);
  console.log('✅ Tabella invoices creata');
} else console.log('✅ invoices già presente');

if (!has('invoice_items')) {
  db.exec(`
    CREATE TABLE invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL DEFAULT 1,
      invoice_id INTEGER NOT NULL,
      ingredient_id INTEGER,
      description TEXT,
      quantity REAL NOT NULL DEFAULT 0,
      unit TEXT,
      unit_price_cents INTEGER NOT NULL DEFAULT 0,
      iva_percent INTEGER NOT NULL DEFAULT 22,
      imponibile_cents INTEGER NOT NULL DEFAULT 0,
      iva_cents INTEGER NOT NULL DEFAULT 0,
      total_cents INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
      FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE SET NULL
    )
  `);
  console.log('✅ Tabella invoice_items creata');
} else console.log('✅ invoice_items già presente');

console.log('DB:', DB_FILE);
db.close();
