const path = require('path');
const Database = require('better-sqlite3');
const DB_FILE = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(__dirname, 'pizzeria.db');
const db = new Database(DB_FILE);

const colExists = (t, c) => db.prepare('PRAGMA table_info(' + t + ')').all().some(x => x.name === c);
const hasTable = (n) => !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(n);

if (!colExists('ingredients', 'prep_time_min')) {
  db.exec("ALTER TABLE ingredients ADD COLUMN prep_time_min INTEGER NOT NULL DEFAULT 1");
  console.log('OK: ingredients.prep_time_min');
}
if (!colExists('ingredients', 'prep_complexity')) {
  db.exec("ALTER TABLE ingredients ADD COLUMN prep_complexity INTEGER NOT NULL DEFAULT 1 CHECK (prep_complexity BETWEEN 1 AND 5)");
  console.log('OK: ingredients.prep_complexity');
}

if (!hasTable('prep_tasks')) {
  db.exec(`
    CREATE TABLE prep_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL DEFAULT 1,
      ingredient_id INTEGER NOT NULL,
      target_date TEXT NOT NULL,
      quantity_to_prep INTEGER NOT NULL DEFAULT 0,
      quantity_prepped INTEGER NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'g',
      priority TEXT NOT NULL DEFAULT 'normale' CHECK (priority IN ('urgente','alta','normale')),
      status TEXT NOT NULL DEFAULT 'da_fare' CHECK (status IN ('da_fare','in_corso','fatto','saltato')),
      prep_time_min INTEGER NOT NULL DEFAULT 1,
      complexity INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE CASCADE,
      UNIQUE (restaurant_id, ingredient_id, target_date)
    )
  `);
  db.exec('CREATE INDEX idx_prep_tasks_date ON prep_tasks(restaurant_id, target_date, status, priority)');
  console.log('OK: tabella prep_tasks + indice');
} else console.log('OK: prep_tasks già presente');

console.log('DB:', DB_FILE);
db.close();
