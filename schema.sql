-- ============================================================
-- SCHEMA DEL DATABASE - Gestionale Pizzeria (MVP)
-- ============================================================
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, phone TEXT, address TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE (restaurant_id, phone)
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE (restaurant_id, name)
);

CREATE TABLE IF NOT EXISTS menu_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, category_id INTEGER, name TEXT NOT NULL, description TEXT, price_cents INTEGER NOT NULL CHECK (price_cents >= 0), is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS drivers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, phone TEXT, is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, customer_id INTEGER, order_type TEXT NOT NULL CHECK (order_type IN ('asporto', 'consegna', 'al_tavolo')), status TEXT NOT NULL DEFAULT 'nuovo' CHECK (status IN ('nuovo', 'in_preparazione', 'pronto', 'in_consegna', 'completato', 'annullato')), total_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_cents >= 0), delivery_address TEXT, driver_id INTEGER, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL, FOREIGN KEY (driver_id) REFERENCES drivers(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, order_id INTEGER NOT NULL, menu_item_id INTEGER NOT NULL, quantity INTEGER NOT NULL CHECK (quantity > 0), unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0), notes TEXT, FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE, FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, key TEXT NOT NULL, value TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE (restaurant_id, key)
);

CREATE TABLE IF NOT EXISTS ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'g', cost_per_unit_cents INTEGER NOT NULL CHECK (cost_per_unit_cents >= 0), stock_quantity INTEGER NOT NULL DEFAULT 0, low_stock_threshold INTEGER NOT NULL DEFAULT 1000, yield_percent INTEGER NOT NULL DEFAULT 100 CHECK (yield_percent BETWEEN 1 AND 100), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS recipe_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, menu_item_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, quantity INTEGER NOT NULL CHECK (quantity > 0), FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE, FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE RESTRICT, UNIQUE (menu_item_id, ingredient_id)
);

CREATE TABLE IF NOT EXISTS order_item_modifiers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, order_item_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, action TEXT NOT NULL CHECK (action IN ('add', 'remove')), price_adjustment_cents INTEGER NOT NULL DEFAULT 0, FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE CASCADE, FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE RESTRICT
);

-- UTENTI (NUOVO)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  restaurant_id INTEGER NOT NULL DEFAULT 1,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'cassa', 'cucina')),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);