# STATO ATTUALE PROGETTO GESTIONALE PIZZERIA

- Generato: Sat Dec  5 01:31:45 UTC 2026
- Node: v24.22.2
- Hostname: codespaces-b9f213

## STRUTTURA FILE (esclusi node_modules, .git)
```
./.env.example
./.gitignore
./Dockerfile
./PROJECT-EXPORT-20261204-0030.md
./PROJECT-EXPORT.md
./README.md
./backup-scheduler.js
./db.js
./fly.toml
./init-db.js
./lib-helpers.js
./migrate-cassa.js
./migrate-hardening.js
./migrate-whatsapp.js
./package.json
./public/cassa.html
./public/comande.html
./public/css/style.css
./public/customers.html
./public/driver.html
./public/drivers.html
./public/index.html
./public/js/cassa.js
./public/js/comande.js
./public/js/common.js
./public/js/customers.js
./public/js/driver.js
./public/js/drivers.js
./public/js/home.js
./public/js/kitchen.js
./public/js/menu.js
./public/js/migrate-categories.js
./public/js/migrate-sort-order.js
./public/js/new-order.js
./public/js/orders.js
./public/js/report.js
./public/js/settings.js
./public/js/users.js
./public/js/warehouse.js
./public/kitchen.html
./public/login.html
./public/menu.html
./public/new-order.html
./public/orders.html
./public/report.html
./public/settings.html
./public/users.html
./public/warehouse.html
./schema.sql
./seed-demo.js
./seed-menu.js
./seed-settings.js
./server.js
./whatsapp-templates.js
./whatsapp.js
```

## CONTENUTO FILE
### FILE: Dockerfile
```
FROM node:20-slim

WORKDIR /app

# Copia package.json e installa dipendenze
COPY package*.json ./
RUN npm install --omit=dev

# Copia il resto del codice
COPY . .

# Crea la cartella per il volume persistente
RUN mkdir -p /data

EXPOSE 3000

CMD ["npm", "start"]
```

### FILE: backup-scheduler.js
```
const { backupDatabase } = require('./lib-helpers');
const schedule = require('node-schedule');

// Backup ogni giorno alle 03:00 (ora locale del server)
schedule.scheduleJob('0 3 * * *', () => {
  try {
    const r = backupDatabase();
    console.log(`[backup] OK: ${r.path} (${(r.size/1024).toFixed(1)} KB)`);
  } catch (e) {
    console.error('[backup] ERRORE:', e.message);
  }
});

console.log('📅 Scheduler backup attivo (ogni giorno alle 03:00).');
```

### FILE: db.js
```
// db.js — Connessione unica e condivisa al database.
// In locale usa ./pizzeria.db; in produzione (Render) usa DB_PATH da env.
const path = require('path');
const Database = require('better-sqlite3');

const DB_FILE = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'pizzeria.db');

// Assicura che la cartella esista (utile su Render dove DB_PATH=/data/pizzeria.db)
const fs = require('fs');
const dir = path.dirname(DB_FILE);
if (!fs.existsSync(dir)) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* silenzioso */ }
}

const db = new Database(DB_FILE);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL'); // WAL migliora concorrenza e crash-safety

console.log(`[db] Database: ${DB_FILE}`);

module.exports = db;
```

### FILE: fly.toml
```
# fly.toml — Configurazione per Fly.io
# Il nome dell'app verrà generato automaticamente dal comando "fly launch"
app = "gestionale-pizzeria"
primary_region = "mxp"  # Milano (Malpensa)

[build]
  builder = "heroku/buildpacks:20"

[env]
  PORT = "3000"
  DB_PATH = "/data/pizzeria.db"
  NODE_ENV = "production"

[[mounts]]
  source = "pizzeria_data"
  destination = "/data"

[http_service]
  internal_port = 3000
  force_https = true
  auto_stop_machines = false   # NON si spegne mai (essenziale per WhatsApp)
  auto_start_machines = false
  min_machines_running = 1

[[vm]]
  size = "shared-cpu-1x"
  memory = "256mb"
```

### FILE: init-db.js
```
const fs   = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const DB_FILE     = path.join(__dirname, 'pizzeria.db');
const SCHEMA_FILE = path.join(__dirname, 'schema.sql');

const db = new Database(DB_FILE);
db.pragma('foreign_keys = ON');

const schemaSql = fs.readFileSync(SCHEMA_FILE, 'utf8');
db.exec(schemaSql);

// Migrazioni precedenti (category_id, sort_order, low_stock_threshold)
// ... (omesse per brevità, ma le ho incluse nel file completo che vedi sotto)
const menuCols = db.prepare(`PRAGMA table_info(menu_items)`).all();
if (!menuCols.some(c => c.name === 'category_id')) {
  db.exec(`ALTER TABLE menu_items ADD COLUMN category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL`);
  if (menuCols.some(c => c.name === 'category')) {
    const oldCats = db.prepare(`SELECT DISTINCT category FROM menu_items WHERE category IS NOT NULL AND category != ''`).all();
    const insertCat = db.prepare(`INSERT OR IGNORE INTO categories (restaurant_id, name) VALUES (1, ?)`);
    const getCatId = db.prepare(`SELECT id FROM categories WHERE restaurant_id = 1 AND name = ?`);
    const updateMenu = db.prepare(`UPDATE menu_items SET category_id = ? WHERE category = ?`);
    db.transaction(() => {
      for (const row of oldCats) { insertCat.run(row.category); const cat = getCatId.get(row.category); if (cat) updateMenu.run(cat.id, row.category); }
    })();
  }
}

const catCols = db.prepare(`PRAGMA table_info(categories)`).all();
if (!catCols.some(c => c.name === 'sort_order')) {
  db.exec(`ALTER TABLE categories ADD COLUMN sort_order INTEGER DEFAULT 0`);
}

const ingCols = db.prepare(`PRAGMA table_info(ingredients)`).all();
if (!ingCols.some(c => c.name === 'low_stock_threshold')) {
  db.exec(`ALTER TABLE ingredients ADD COLUMN low_stock_threshold INTEGER NOT NULL DEFAULT 1000`);
}

// CREAZIONE UTENTE ADMIN DI DEFAULT (Se non esiste)
const adminExists = db.prepare(`SELECT id FROM users WHERE username = 'admin'`).get();
if (!adminExists) {
  console.log("🛠️ Creazione utente Admin di default...");
  const hash = bcrypt.hashSync('admin123', 10); // Password: admin123
  db.prepare(`INSERT INTO users (username, password_hash, role, name) VALUES ('admin', ?, 'admin', 'Titolare')`).run(hash);
  console.log("✅ Utente 'admin' creato. Password: 'admin123' (CAMBIALA SUBITO DOPO!)");
}

console.log('✅ Database pronto e aggiornato.\n');
db.close();```

### FILE: lib-helpers.js
```
// lib-helpers.js — Helper per backup, logging, fuso orario
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DB_FILE = path.join(__dirname, 'pizzeria.db');

/**
 * Crea un backup del database usando VACUUM INTO (nativo SQLite).
 * Più robusto di db.backup() perché non richiede connessioni multiple.
 */
function backupDatabase() {
  const backupsDir = path.join(__dirname, 'backups');
  if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
  const dest = path.join(backupsDir, `pizzeria-${timestamp}.db`);

  const db = new Database(DB_FILE);
  try {
    db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
    const size = fs.statSync(dest).size;
    db.prepare(`INSERT INTO backup_log (restaurant_id, file_path, file_size) VALUES (1, ?, ?)`).run(dest, size);
    // Pulizia: tieni gli ultimi 7
    const all = fs.readdirSync(backupsDir).filter(f => f.startsWith('pizzeria-')).sort();
    while (all.length > 7) {
      const old = all.shift();
      try { fs.unlinkSync(path.join(backupsDir, old)); } catch (e) {}
    }
    return { path: dest, size };
  } finally {
    db.close();
  }
}

/**
 * Scrive un log applicativo. Non lancia mai eccezioni.
 */
function log(db, level, category, message, details) {
  try {
    db.prepare(`INSERT INTO app_logs (restaurant_id, level, category, message, details) VALUES (1, ?, ?, ?, ?)`)
      .run(level, category, String(message).slice(0, 500), details ? JSON.stringify(details).slice(0, 2000) : null);
  } catch (e) { /* silenzioso */ }
}

module.exports = { backupDatabase, log };
```

### FILE: migrate-cassa.js
```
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
```

### FILE: migrate-hardening.js
```
const path = require('path');
const Database = require('better-sqlite3');
const db = new Database(path.join(__dirname, 'pizzeria.db'));
db.pragma('foreign_keys = ON');

// Tabella per idempotency webhook WhatsApp (message_id unique)
db.exec(`
  CREATE TABLE IF NOT EXISTS webhook_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL,
    external_id TEXT NOT NULL,
    payload TEXT,
    processed_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(source, external_id)
  );
`);

// Tabella di log applicativo
db.exec(`
  CREATE TABLE IF NOT EXISTS app_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    level TEXT NOT NULL DEFAULT 'info',
    category TEXT NOT NULL,
    message TEXT NOT NULL,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Tabella backup metadata
db.exec(`
  CREATE TABLE IF NOT EXISTS backup_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL DEFAULT 1,
    file_path TEXT NOT NULL,
    file_size INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'ok'
  );
`);

// Aggiungi colonna annullato_at agli ordini se manca
const orderCols = db.prepare(`PRAGMA table_info(orders)`).all();
if (!orderCols.some(c => c.name === 'annullato_at')) {
  db.exec(`ALTER TABLE orders ADD COLUMN annullato_at TEXT`);
  console.log('✅ Colonna annullato_at aggiunta a orders.');
}
if (!orderCols.some(c => c.name === 'annullato_motivo')) {
  db.exec(`ALTER TABLE orders ADD COLUMN annullato_motivo TEXT`);
  console.log('✅ Colonna annullato_motivo aggiunta a orders.');
}

console.log('✅ Tabelle webhook_events, app_logs, backup_log pronte.');
db.close();
```

### FILE: migrate-whatsapp.js
```
const db = require('better-sqlite3')('pizzeria.db');
db.pragma('foreign_keys = ON');

db.exec(`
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
`);

const defaults = {
  whatsapp_enabled: '0',
  whatsapp_phone_number_id: '',
  whatsapp_access_token: '',
  whatsapp_webhook_verify_token: 'pizzeria-verify-' + Math.random().toString(36).substring(2, 12),
  whatsapp_business_name: ''
};
const ins = db.prepare(`INSERT OR IGNORE INTO settings (restaurant_id, key, value) VALUES (1, ?, ?)`);
for (const [k, v] of Object.entries(defaults)) ins.run(k, v);

console.log('✅ Tabella whatsapp_messages e settings creati');
console.log('   Verify token (per Meta webhook):', db.prepare(`SELECT value FROM settings WHERE key='whatsapp_webhook_verify_token'`).get().value);
db.close();
```

### FILE: package.json
```
{
  "name": "gestionale-pizzeria",
  "version": "1.0.0",
  "description": "Gestionale per pizzeria - MVP",
  "main": "index.js",
  "scripts": {
    "test": "echo \"Error: no test specified\" && exit 1",
    "start": "node server.js"
  },
  "repository": {
    "type": "git",
    "url": "git+https://github.com/Alezeys/gestionale-pizzeria.git"
  },
  "keywords": [],
  "author": "",
  "license": "ISC",
  "type": "commonjs",
  "bugs": {
    "url": "https://github.com/Alezeys/gestionale-pizzeria/issues"
  },
  "homepage": "https://github.com/Alezeys/gestionale-pizzeria#readme",
  "dependencies": {
    "bcryptjs": "^3.0.3",
    "better-sqlite3": "^13.2.0",
    "better-sqlite3-session-store": "^0.1.0",
    "cors": "^2.8.6",
    "express": "^5.3.0",
    "express-session": "^1.19.0",
    "node-schedule": "^2.1.2"
  },
  "engines": {
    "node": ">=20.0.0"
  }
}```

### FILE: public/cassa.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Cassa</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .cassa-layout { display: grid; grid-template-columns: 1fr 340px; gap: 1rem; align-items: start; }
    @media (max-width: 900px) { .cassa-layout { grid-template-columns: 1fr; } }
    .order-cassa-card { background: white; border-radius: var(--raggio); padding: 1rem; margin-bottom: 0.8rem; box-shadow: var(--ombra); border-left: 5px solid #ff9800; }
    .order-cassa-card.pagato { opacity: 0.55; border-left-color: #2e7d32; }
    .order-header-cassa { display: flex; justify-content: space-between; font-weight: 700; margin-bottom: 0.3rem; }
    .pay-buttons { display: flex; gap: 0.4rem; margin-top: 0.7rem; flex-wrap: wrap; }
    .pay-buttons button { flex: 1; min-width: 80px; padding: 0.5rem; font-size: 0.85rem; }
    .pay-buttons .contanti { background: #2e7d32; }
    .pay-buttons .carta { background: #1976d2; }
    .pay-buttons .satispay { background: #d32f2f; }
    .shift-panel { background: white; border-radius: var(--raggio); padding: 1rem; box-shadow: var(--ombra); position: sticky; top: 1rem; }
    .shift-panel h3 { margin-top: 0; color: var(--colore-principale); }
    .shift-status { padding: 0.6rem; border-radius: 4px; margin-bottom: 0.8rem; font-weight: 600; }
    .shift-status.aperto { background: #e8f5e9; color: #2e7d32; }
    .shift-status.chiuso { background: #ffebee; color: #c62828; }
    .summary-row { display: flex; justify-content: space-between; padding: 0.25rem 0; font-size: 0.9rem; }
    .summary-row.total { border-top: 2px solid #ddd; margin-top: 0.4rem; padding-top: 0.4rem; font-weight: 700; }
    .fiscal-note { margin-top: 2rem; padding: 1rem; background: #fff3e0; border-left: 4px solid #ff9800; border-radius: 4px; font-size: 0.9rem; color: #333; line-height: 1.5; }
    .fiscal-note strong { color: #e65100; }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>💰 Cassa</h1>
    <p class="subtitle">Incassa gli ordini e chiudi il turno</p>
  </header>
  <main>
    <div id="message-box"></div>
    <div class="cassa-layout">
      <div>
        <h2 style="color:var(--colore-principale); font-size:1.1rem; margin-bottom:1rem;">Ordini da incassare</h2>
        <div id="orders-cassa"></div>
      </div>
      <div>
        <div class="shift-panel" id="shift-panel">
          <h3>Turno di cassa</h3>
          <div id="shift-content"><p>Caricamento...</p></div>
        </div>
      </div>
    </div>

    <div class="fiscal-note">
      <strong>⚠️ Nota importante:</strong> Questo sistema registra i pagamenti <strong>internamente</strong> per il controllo di gestione (quadratura turno, report al commercialista, incassi per metodo). <strong>NON sostituisce il registratore di cassa fiscale (RT)</strong>: continua a battere lo scontrino sul tuo RT come sempre. Le due cose sono complementari: il RT serve allo Stato, questo serve a te.
    </div>
  </main>
  <script src="/js/common.js"></script>
  <script src="/js/cassa.js"></script>
</body>
</html>
```

### FILE: public/comande.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Stazione Comande</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .comande-header { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; margin-bottom: 1.5rem; background: white; padding: 1rem; border-radius: var(--raggio); box-shadow: var(--ombra); }
    .comande-header label { font-weight: 600; font-size: 0.9rem; }
    .comande-header select { padding: 0.5rem; border: 1px solid var(--colore-bordo); border-radius: var(--raggio); font-size: 0.95rem; }
    .comanda-row { background: white; border-radius: var(--raggio); padding: 1rem; margin-bottom: 0.8rem; box-shadow: var(--ombra); display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; border-left: 5px solid var(--colore-bordo); }
    .comanda-row.nuovo { border-left-color: var(--colore-principale); }
    .comanda-row.in_preparazione { border-left-color: #ff9800; }
    .comanda-row.pronto { border-left-color: #2e7d32; }
    .comanda-row.completato { opacity: 0.6; border-left-color: #999; }
    .comanda-info h3 { margin: 0 0 0.3rem; font-size: 1.05rem; }
    .comanda-info p { margin: 0; font-size: 0.85rem; color: #666; }
    .comanda-badge { display: inline-block; padding: 0.15rem 0.5rem; border-radius: 4px; font-size: 0.75rem; font-weight: 700; color: white; margin-left: 0.4rem; }
    .badge-nuovo { background: #d32f2f; }
    .badge-in_preparazione { background: #ff9800; }
    .badge-pronto { background: #2e7d32; }
    .badge-completato { background: #999; }
    .comanda-actions button { padding: 0.6rem 1rem; font-size: 0.9rem; background: #455a64; }
    .toolbar { display: flex; gap: 0.5rem; margin-bottom: 1rem; flex-wrap: wrap; align-items: center; }
    .toolbar button { padding: 0.7rem 1.2rem; }
    .big-print-btn { background: var(--colore-principale) !important; font-weight: 700; }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>🖨️ Stazione Comande</h1>
    <p class="subtitle">Stampa le comande per la cucina</p>
  </header>
  <main>
    <div id="message-box"></div>

    <div class="comande-header">
      <label for="filter-status">Filtra:</label>
      <select id="filter-status">
        <option value="nuovo">📋 Solo nuovi (da preparare)</option>
        <option value="in_preparazione">🔥 In preparazione</option>
        <option value="pronto">✅ Pronti</option>
        <option value="">Tutti gli ordini</option>
      </select>
      <button onclick="loadOrders()" style="background:#1976d2;">🔄 Aggiorna</button>
    </div>

    <div class="toolbar">
      <button class="big-print-btn" onclick="printAll()">🖨️ Stampa TUTTE le comande</button>
      <span id="counter" style="display:flex; align-items:center; color:#666; font-size:0.9rem;"></span>
    </div>

    <div id="comande-list"><p style="text-align:center; color:#666; padding:2rem;">Caricamento...</p></div>
  </main>

  <script src="/js/common.js"></script>
  <script src="/js/comande.js"></script>
</body>
</html>
```

### FILE: public/css/style.css
```
/* Stili condivisi del gestionale. Usa variabili CSS che il JavaScript
   aggiorna in base alle impostazioni del database. */

:root {
  --colore-principale: #d32f2f;
  --colore-secondario: #ffffff;
  --colore-testo: #222222;
  --colore-sfondo: #f5f5f5;
  --colore-bordo: #e0e0e0;
  --colore-successo: #2e7d32;
  --colore-pericolo: #d32f2f;
  --raggio: 8px;
  --ombra: 0 2px 6px rgba(0, 0, 0, 0.08);
}

* { box-sizing: border-box; }

body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: var(--colore-sfondo);
  color: var(--colore-testo);
  line-height: 1.5;
}

header {
  background: var(--colore-principale);
  color: var(--colore-secondario);
  padding: 1.2rem 1.5rem;
  text-align: center;
}

header h1 { margin: 0; font-size: 1.5rem; }
header .subtitle { margin: 0.3rem 0 0; opacity: 0.9; font-size: 0.95rem; }

nav.back-bar {
  background: rgba(0, 0, 0, 0.12);
  padding: 0.4rem 1rem;
  text-align: left;
  margin: -1.2rem -1.5rem 1rem -1.5rem;
}
nav.back-bar a {
  color: var(--colore-secondario);
  text-decoration: none;
  font-weight: 500;
  font-size: 0.9rem;
}

main { padding: 1.5rem; max-width: 900px; margin: 0 auto; }

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 1rem;
}

.card {
  background: white;
  border-radius: var(--raggio);
  padding: 1.3rem;
  text-decoration: none;
  color: var(--colore-testo);
  box-shadow: var(--ombra);
  border-left: 4px solid var(--colore-principale);
  transition: transform 0.15s;
  display: block;
}
.card:hover { transform: translateY(-2px); }
.card-icon { font-size: 2rem; display: block; margin-bottom: 0.4rem; }
.card h2 { margin: 0 0 0.3rem; font-size: 1.05rem; }
.card p { margin: 0; font-size: 0.88rem; color: #666; }
.card .badge {
  display: inline-block; margin-top: 0.5rem; padding: 0.15rem 0.5rem;
  background: #eee; color: #666; border-radius: 4px; font-size: 0.75rem;
}

footer { text-align: center; padding: 1.2rem; color: #666; font-size: 0.9rem; }

/* Form */
.section {
  background: white; border-radius: var(--raggio);
  padding: 1.3rem; box-shadow: var(--ombra); margin-bottom: 1.2rem;
}
.section h2 { margin: 0 0 1rem; color: var(--colore-principale); font-size: 1.05rem; }
.form-group { margin-bottom: 1rem; }
form label { display: block; margin-bottom: 0.3rem; font-weight: 500; }
form input[type="text"], form input[type="color"] {
  width: 100%; padding: 0.55rem; border: 1px solid var(--colore-bordo);
  border-radius: var(--raggio); font-size: 1rem; font-family: inherit;
}
form input[type="color"] { height: 46px; padding: 0.2rem; cursor: pointer; }
.toggle-row { display: flex; align-items: center; gap: 0.6rem; }
.toggle-row input[type="checkbox"] { width: 22px; height: 22px; cursor: pointer; }

button, .btn {
  background: var(--colore-principale); color: var(--colore-secondario);
  border: none; padding: 0.7rem 1.4rem; border-radius: var(--raggio);
  font-size: 1rem; cursor: pointer; font-weight: 500;
}
button:hover { opacity: 0.9; }

.message { padding: 0.8rem 1rem; border-radius: var(--raggio); margin-bottom: 1rem; font-weight: 500; }
.message.success { background: #e8f5e9; color: var(--colore-successo); }
.message.error   { background: #ffebee; color: var(--colore-pericolo); }

@media (max-width: 600px) {
  main { padding: 1rem; }
  header h1 { font-size: 1.25rem; }
  .cards { grid-template-columns: 1fr; }
}```

### FILE: public/customers.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Clienti</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .customer-card {
      background: white; border-radius: var(--raggio); padding: 1rem; margin-bottom: 1rem;
      box-shadow: var(--ombra); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem;
      border-left: 4px solid var(--colore-bordo);
    }
    .customer-card.dormant { border-left-color: #d32f2f; background: #fffafa; }
    .customer-info h3 { margin: 0 0 0.3rem 0; font-size: 1.1rem; }
    .customer-info p { margin: 0; font-size: 0.9rem; color: #666; }
    .badge-dormant { background: #ffebee; color: #d32f2f; padding: 0.2rem 0.5rem; border-radius: 4px; font-size: 0.75rem; font-weight: 700; margin-left: 0.5rem; }
    .customer-stats { display: flex; gap: 1.5rem; font-size: 0.9rem; }
    .stat-item { display: flex; flex-direction: column; text-align: right; }
    .stat-item strong { font-size: 1.1rem; color: var(--colore-principale); }
    .whatsapp-btn { background: #25D366; color: white; text-decoration: none; padding: 0.6rem 1rem; border-radius: var(--raggio); font-weight: 700; display: inline-flex; align-items: center; gap: 0.4rem; }
    @media (max-width: 700px) {
      .customer-stats { width: 100%; justify-content: space-between; }
      .stat-item { text-align: left; }
    }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>👥 Clienti</h1>
    <p class="subtitle">Scopri chi spende di più e chi non si fa sentire da un po'</p>
  </header>

  <main>
    <div id="message-box"></div>

    <div class="filter-bar" style="display:flex; gap:0.5rem; margin-bottom:1.5rem; background:white; padding:1rem; border-radius:var(--raggio); box-shadow:var(--ombra); align-items:center;">
      <label for="search" style="font-weight:600;">Cerca:</label>
      <input type="text" id="search" placeholder="Nome o telefono..." style="flex:1; padding:0.5rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;">
      <button onclick="loadCustomers()" style="padding:0.5rem 1rem;">🔄 Aggiorna</button>
    </div>

    <div id="customers-list">
      <p style="text-align:center; color:#666;">Caricamento...</p>
    </div>
  </main>

  <script src="/js/common.js"></script>
  <script src="/js/customers.js"></script>
</body>
</html>```

### FILE: public/driver.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Le mie consegne</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .driver-order { background: white; border-radius: var(--raggio); padding: 1.2rem; margin-bottom: 1rem; box-shadow: var(--ombra); border-left: 6px solid #1976d2; }
    .driver-order-header { display: flex; justify-content: space-between; margin-bottom: 0.8rem; font-weight: 700; font-size: 1.1rem; }
    .driver-address { background: #f5f5f5; padding: 0.8rem; border-radius: 4px; margin-bottom: 0.8rem; font-weight: 500; }
    .driver-actions button { width: 100%; padding: 1rem; font-size: 1.1rem; margin-top: 0.5rem; }
  </style>
</head>
<body>
  <header>
    <div class="user-bar" style="background: rgba(0,0,0,0.15); padding: 0.5rem 1rem; display: flex; justify-content: space-between; align-items: center; font-size: 0.9rem;">
      <span id="user-info">Caricamento...</span>
      <button class="logout-btn" onclick="logout()" style="background: transparent; border: 1px solid white; color: white; padding: 0.3rem 0.8rem; border-radius: 4px; cursor: pointer;">Esci</button>
    </div>
    <h1>🛵 Le mie consegne</h1>
    <p class="subtitle">Ordini da portare a destinazione</p>
  </header>
  <main>
    <div id="message-box"></div>
    <div id="orders-list"><p style="text-align:center;">Caricamento...</p></div>
  </main>
  <script src="/js/common.js"></script>
  <script src="/js/driver.js"></script>
</body>
</html>
```

### FILE: public/drivers.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Fattorini</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .driver-row { display: flex; justify-content: space-between; align-items: center; padding: 0.8rem; border-bottom: 1px solid var(--colore-bordo); }
    .driver-row.inactive { opacity: 0.5; background: #f5f5f5; }
    .status-badge { display: inline-block; padding: 0.2rem 0.6rem; border-radius: 12px; font-size: 0.75rem; font-weight: 600; }
    .status-active { background: #e8f5e9; color: #2e7d32; }
    .status-inactive { background: #ffebee; color: #c62828; }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>🛵 Fattorini</h1>
    <p class="subtitle">Gestisci il team delle consegne</p>
  </header>
  <main>
    <div id="message-box"></div>

    <div class="section">
      <h2 id="form-title">➕ Aggiungi un fattorino</h2>
      <form id="driver-form">
        <input type="hidden" id="d-id">
        <div class="form-group">
          <label>Nome *</label>
          <input type="text" id="d-name" required placeholder="es. Marco Rossi" style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;">
        </div>
        <div class="form-group">
          <label>Telefono</label>
          <input type="text" id="d-phone" placeholder="es. 3331234567" style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;">
        </div>
        <button type="submit" id="d-submit">Aggiungi Fattorino</button>
        <button type="button" id="d-cancel" onclick="resetForm()" style="display:none; background:#999;">Annulla</button>
      </form>
    </div>

    <div class="section">
      <h2>I tuoi fattorini</h2>
      <div id="drivers-list"><p style="color:#666;">Caricamento...</p></div>
    </div>
  </main>
  <script src="/js/common.js"></script>
  <script src="/js/drivers.js"></script>
</body>
</html>
```

### FILE: public/index.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Gestionale Pizzeria</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .user-bar { background: rgba(0,0,0,0.15); padding: 0.5rem 1rem; display: flex; justify-content: space-between; align-items: center; font-size: 0.9rem; }
    .logout-btn { background: transparent; border: 1px solid var(--colore-secondario); color: var(--colore-secondario); padding: 0.3rem 0.8rem; border-radius: 4px; cursor: pointer; font-size: 0.85rem; }
    .logout-btn:hover { background: rgba(255,255,255,0.2); }
  </style>
</head>
<body>
  <header>
    <div class="user-bar">
      <span id="user-info">Caricamento...</span>
      <button class="logout-btn" onclick="logout()">Esci</button>
    </div>
    <h1 id="nome-pizzeria">Gestionale Pizzeria</h1>
    <p class="subtitle">Sistema di gestione ordini</p>
  </header>

  <main>
    <div class="cards" id="home-cards">
      <p style="text-align:center;">Caricamento...</p>
    </div>
  </main>

  <footer>
    <p id="messaggio-footer"></p>
  </footer>

  <script src="/js/common.js"></script>
  <script src="/js/home.js"></script>
</body>
</html>```

### FILE: public/js/cassa.js
```
let settings = {};
let orders = [];
let currentShift = null;

async function initCassa() {
  settings = await loadAndApplySettings();
  await Promise.all([loadShift(), loadOrders()]);
  setInterval(loadOrders, 10000);
  setInterval(loadShift, 15000);
}

async function loadShift() {
  try { currentShift = await API.get('/api/cassa/shift'); renderShift(); } catch (err) { console.error(err); }
}

async function loadOrders() {
  try { orders = await API.get('/api/cassa/orders'); renderOrders(); } catch (err) { console.error(err); }
}

function renderOrders() {
  const container = document.getElementById('orders-cassa');
  const now = new Date();
  const daIncassare = orders.filter(o => o.payment_status === 'non_pagato' && o.status !== 'annullato');
  const pagati = orders.filter(o => {
    if (o.payment_status !== 'pagato') return false;
    // Se completato, mostra solo se creato nelle ultime 24h
    if (o.status === 'completato') {
      const created = new Date(o.created_at + 'Z');
      return (now - created) < 24 * 60 * 60 * 1000;
    }
    return true;
  });

  if (daIncassare.length === 0 && pagati.length === 0) {
    container.innerHTML = '<p style="color:#666; text-align:center; padding:2rem;">Nessun ordine attivo al momento.</p>';
    return;
  }
  let html = '';
  if (daIncassare.length > 0) {
    html += '<h3 style="font-size:1rem; color:#ff9800; margin-bottom:0.5rem;">Da incassare</h3>';
    html += daIncassare.map(o => renderCassaCard(o)).join('');
  }
  if (pagati.length > 0) {
    html += '<h3 style="font-size:1rem; color:#2e7d32; margin:1rem 0 0.5rem;">Incassati (ultime 24h)</h3>';
    html += pagati.map(o => renderCassaCard(o)).join('');
  }
  container.innerHTML = html;
}

function renderCassaCard(o) {
  const time = new Date(o.created_at + 'Z').toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const isPagato = o.payment_status === 'pagato';
  return `
    <div class="order-cassa-card ${isPagato ? 'pagato' : ''}">
      <div class="order-header-cassa">
        <span>Ordine #${o.id} · ${time}</span>
        <span>${formatPrice(o.total_cents, settings.valuta || '€')}</span>
      </div>
      <div style="font-size:0.85rem; color:#666;">
        ${o.customer_name ? escapeHtml(o.customer_name) : 'Cliente occasionale'} · ${o.order_type}
        ${isPagato ? '<span style="color:#2e7d32; font-weight:700;"> ✅ PAGATO</span>' : ''}
      </div>
      ${!isPagato ? `
        <div class="pay-buttons">
          <button class="contanti" onclick="pay(${o.id}, 'contanti')">💵 Contanti</button>
          <button class="carta" onclick="pay(${o.id}, 'carta')">💳 Carta</button>
          <button class="satispay" onclick="pay(${o.id}, 'satispay')">📱 Satispay</button>
        </div>
      ` : `
        <div style="margin-top:0.7rem;">
          <button onclick="refundOrder(${o.id})" style="width:100%; background:#c62828; padding:0.5rem; font-size:0.85rem;">↩️ Rimborsa</button>
        </div>
      `}
    </div>
  `;
}

async function pay(orderId, method) {
  if (!currentShift || currentShift.status !== 'aperto') {
    showMessage('❌ Devi prima aprire un turno di cassa.', 'error'); return;
  }
  try {
    await API.post(`/api/cassa/pay/${orderId}`, { method });
    showMessage('✅ Pagamento registrato.', 'success');
    await Promise.all([loadOrders(), loadShift()]);
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function refundOrder(orderId) {
  if (!currentShift || currentShift.status !== 'aperto') {
    showMessage('❌ Devi prima aprire un turno di cassa.', 'error'); return;
  }
  const reason = prompt('Motivo del rimborso (opzionale):');
  if (reason === null) return;
  if (!confirm('Confermi il rimborso completo di questo ordine?')) return;
  try {
    const r = await API.post(`/api/cassa/refund/${orderId}`, { reason });
    showMessage(`✅ Rimborso registrato: ${formatPrice(r.refunded_cents, settings.valuta || '€')} via ${r.method}.`, 'success');
    await Promise.all([loadOrders(), loadShift()]);
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderShift() {
  const container = document.getElementById('shift-content');
  if (!currentShift || currentShift.status !== 'aperto') {
    container.innerHTML = `
      <div class="shift-status chiuso">🔴 Nessun turno aperto</div>
      <p style="font-size:0.9rem; color:#666;">Apri un turno per iniziare a incassare.</p>
      <button onclick="openShift()" style="width:100%;">🔓 Apri turno</button>
    `;
    return;
  }
  const incassato = currentShift.total_incassato_cents || 0;
  const contanti = currentShift.totale_contanti_cents || 0;
  const atteso = (currentShift.opening_float_cents || 0) + contanti;
  container.innerHTML = `
    <div class="shift-status aperto">🟢 Turno aperto dalle ${currentShift.opened_at.substring(11,16)}</div>
    <div class="summary-row"><span>Fondo iniziale</span><span>${formatPrice(currentShift.opening_float_cents, '€')}</span></div>
    <div class="summary-row"><span>Incassato totale</span><span>${formatPrice(incassato, '€')}</span></div>
    <div class="summary-row"><span>di cui contanti</span><span>${formatPrice(contanti, '€')}</span></div>
    <div class="summary-row total"><span>Contanti attesi in cassa</span><span>${formatPrice(atteso, '€')}</span></div>
    <button onclick="closeShift()" style="width:100%; margin-top:0.8rem; background:#c62828;">🔒 Chiudi turno</button>
  `;
}

async function openShift() {
  const input = prompt('Quanto fondo cassa hai all\'apertura? (es. 100,00)');
  if (input === null) return;
  const euro = parseFloat(input.replace(',', '.'));
  if (isNaN(euro) || euro < 0) return alert('Importo non valido.');
  try {
    await API.post('/api/cassa/shift/open', { opening_float_cents: Math.round(euro * 100) });
    await loadShift();
    showMessage('✅ Turno aperto.', 'success');
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function closeShift() {
  const input = prompt('Quanto contante hai DAVVERO in cassa ora? (es. 350,00)');
  if (input === null) return;
  const euro = parseFloat(input.replace(',', '.'));
  if (isNaN(euro) || euro < 0) return alert('Importo non valido.');
  if (!confirm('Confermi la chiusura del turno?')) return;
  try {
    const result = await API.post('/api/cassa/shift/close', { declared_cash_cents: Math.round(euro * 100) });
    const diff = result.difference_cents;
    const msg = diff === 0 ? '✅ Conti perfetti! Differenza: 0 €.' : (diff > 0 ? `⚠️ Hai ${formatPrice(diff, '€')} in PIÙ del previsto.` : `⚠️ Ti mancano ${formatPrice(Math.abs(diff), '€')}.`);
    showMessage(msg, diff === 0 ? 'success' : 'error');
    await loadShift();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 6000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initCassa();
```

### FILE: public/js/comande.js
```
let settings = {};
let allOrders = [];

const TICKET_CSS = `
  @page { margin: 8mm; }
  * { box-sizing: border-box; }
  body { background: #fff; }
  .ticket { font-family: 'Courier New', Consolas, monospace; font-size: 13px; max-width: 320px; margin: 0 auto; padding: 8px; color: #000; page-break-after: always; }
  .ticket:last-child { page-break-after: auto; }
  .ticket h1 { font-size: 18px; text-align: center; margin: 0 0 6px; border-bottom: 2px solid #000; padding-bottom: 6px; letter-spacing: 1px; }
  .ticket .meta { text-align: center; margin-bottom: 10px; font-size: 11px; line-height: 1.5; }
  .ticket .meta strong { font-size: 13px; }
  .ticket .items { border-top: 1px dashed #000; padding-top: 6px; }
  .ticket .item { padding: 5px 0; border-bottom: 1px dotted #666; font-size: 13px; }
  .ticket .item .qty { font-weight: bold; font-size: 14px; }
  .ticket .item .note { font-style: italic; font-size: 11px; }
  .ticket .mods { margin-left: 18px; margin-top: 3px; font-weight: bold; font-size: 12px; }
  .ticket .notes-box { margin-top: 10px; padding: 6px; border: 2px solid #000; font-weight: bold; font-size: 12px; }
  .ticket .footer { text-align: center; margin-top: 12px; border-top: 2px solid #000; padding-top: 6px; font-size: 10px; }
  .no-print { text-align: center; padding: 10px; background: #f0f0f0; margin-bottom: 10px; border-radius: 4px; }
  .no-print button { padding: 8px 14px; font-size: 14px; cursor: pointer; margin: 0 3px; border: 1px solid #ccc; border-radius: 4px; background: #fff; }
  @media print { .no-print { display: none !important; } .ticket { max-width: none; } }
`;

async function initComande() {
  settings = await loadAndApplySettings();
  document.getElementById('filter-status').addEventListener('change', loadOrders);
  await loadOrders();
}

async function loadOrders() {
  const status = document.getElementById('filter-status').value;
  const url = status ? `/api/orders?status=${status}` : '/api/orders';
  try {
    allOrders = await API.get(url);
    renderOrders();
  } catch (err) {
    document.getElementById('comande-list').innerHTML = `<p style="color:red;">❌ ${err.message}</p>`;
  }
}

function renderOrders() {
  const container = document.getElementById('comande-list');
  const counter = document.getElementById('counter');
  counter.textContent = `(${allOrders.length} ordini)`;

  if (allOrders.length === 0) {
    container.innerHTML = '<p style="text-align:center; color:#666; padding:2rem;">Nessun ordine da stampare con questo filtro.</p>';
    return;
  }

  container.innerHTML = allOrders.map(o => {
    const time = new Date(o.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const date = new Date(o.created_at).toLocaleDateString('it-IT');
    const typeLabel = { asporto: '🏃 Asporto', consegna: '🛵 Consegna', al_tavolo: '🍽️ Al tavolo' }[o.order_type] || o.order_type;
    const statusLabel = { nuovo: 'NUOVO', in_preparazione: 'IN PREP.', pronto: 'PRONTO', completato: 'COMPLETATO' }[o.status] || o.status;
    const schedBadge = o.scheduled_for ? ` · ⏰ ${o.scheduled_for.substring(11,16)}` : '';
    return `
      <div class="comanda-row ${o.status}">
        <div class="comanda-info">
          <h3>Ordine #${o.id}
            <span class="comanda-badge badge-${o.status}">${statusLabel}</span>
          </h3>
          <p>${date} · ${time}${schedBadge} · ${typeLabel}${o.customer_name ? ' · ' + escapeHtml(o.customer_name) : ''}</p>
          <p>${o.items.length} piatti · ${o.items.reduce((s, i) => s + i.quantity, 0)} pezzi</p>
        </div>
        <div class="comanda-actions">
          <button onclick="printSingle(${o.id})">🖨️ Stampa</button>
        </div>
      </div>
    `;
  }).join('');
}

function generateTicketBody(order) {
  const time = new Date(order.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const dateStr = new Date(order.created_at).toLocaleDateString('it-IT');
  const typeLabel = { asporto: 'ASPORTO', consegna: 'CONSEGNA', al_tavolo: 'AL TAVOLO' }[order.order_type] || order.order_type;
  const schedLine = order.scheduled_for ? `<br>⏰ <strong>PER LE ${order.scheduled_for.substring(11, 16)}</strong>` : '';

  const itemsHtml = order.items.map(i => {
    let mHtml = '';
    if (i.modifiers && i.modifiers.length > 0) {
      mHtml = '<div class="mods">' + i.modifiers.map(m =>
        m.action === 'add' ? `+ EXTRA ${escapeHtml(m.ingredient_name)}` :
        m.action === 'remove' ? `- SENZA ${escapeHtml(m.ingredient_name)}` : ''
      ).join('<br>') + '</div>';
    }
    const nHtml = i.notes ? ` <span class="note">(${escapeHtml(i.notes)})</span>` : '';
    return `<div class="item"><span class="qty">${i.quantity}×</span> ${escapeHtml(i.menu_item_name)}${nHtml}${mHtml}</div>`;
  }).join('');

  return `<h1>🍕 ORDINE #${order.id}</h1>
    <div class="meta">
      ${dateStr} · ore ${time}${schedLine}<br>
      <strong>${typeLabel}</strong>
      ${order.customer_name ? '<br>👤 ' + escapeHtml(order.customer_name) : ''}
      ${order.delivery_address ? '<br>📍 ' + escapeHtml(order.delivery_address) : ''}
    </div>
    <div class="items">${itemsHtml}</div>
    ${order.notes ? '<div class="notes-box">⚠️ NOTE: ' + escapeHtml(order.notes) + '</div>' : ''}
    <div class="footer">— Comanda #${order.id} —</div>`;
}

function printTickets(orders, title) {
  if (orders.length === 0) { alert('Nessun ordine da stampare.'); return; }
  const win = window.open('', '_blank', 'width=450,height=750');
  if (!win) { alert('Consenti i popup per questo sito.'); return; }
  const ticketsHtml = orders.map(o => `<div class="ticket">${generateTicketBody(o)}</div>`).join('');
  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${title}</title><style>${TICKET_CSS}</style></head><body><div class="no-print"><button onclick="window.print()">🖨️ Stampa</button><button onclick="window.close()">✕ Chiudi</button></div>${ticketsHtml}</body></html>`);
  win.document.close();
  setTimeout(() => { win.focus(); win.print(); }, 500);
}

function printSingle(id) {
  const o = allOrders.find(x => x.id === id);
  if (o) printTickets([o], `Comanda #${o.id}`);
}

function printAll() {
  if (allOrders.length === 0) { alert('Nessun ordine da stampare.'); return; }
  printTickets(allOrders, `${allOrders.length} comande`);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

initComande();
```

### FILE: public/js/common.js
```
const API = {
  async _req(method, path, body) {
    const opts = { method, headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const r = await fetch(path, opts);
    
    // GESTIONE SESSIONE SCADUTA / NON LOGGATO
    if (r.status === 401 && !path.includes('/api/login')) {
      window.location.href = '/login.html';
      throw new Error('Sessione scaduta');
    }

    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      throw new Error(err.error || `${method} ${path} → ${r.status}`);
    }
    return r.json();
  },
  get:   (p)    => API._req('GET', p),
  post:  (p, b) => API._req('POST', p, b),
  put:   (p, b) => API._req('PUT', p, b),
  patch: (p, b) => API._req('PATCH', p, b),
};

function applySettings(settings) {
  const root = document.documentElement;
  if (settings.colore_principale) root.style.setProperty('--colore-principale', settings.colore_principale);
  if (settings.colore_secondario) root.style.setProperty('--colore-secondario', settings.colore_secondario);
  if (settings.colore_testo)      root.style.setProperty('--colore-testo', settings.colore_testo);
  const nomeEl = document.getElementById('nome-pizzeria');
  if (nomeEl && settings.nome_pizzeria) nomeEl.textContent = settings.nome_pizzeria;
  const footerEl = document.getElementById('messaggio-footer');
  if (footerEl && settings.messaggio_pie_pagina) footerEl.textContent = settings.messaggio_pie_pagina;
  document.title = (settings.nome_pizzeria || 'Gestionale Pizzeria') + ' · Gestionale';
}

async function loadAndApplySettings() {
  try {
    const settings = await API.get('/api/settings');
    applySettings(settings);
    return settings;
  } catch (err) {
    console.error('Errore impostazioni:', err);
    return {};
  }
}

function formatPrice(cents, valuta = '€') {
  return (cents / 100).toFixed(2).replace('.', ',') + ' ' + valuta;
}```

### FILE: public/js/customers.js
```
let settings = {};
let allCustomers = [];

async function initCustomersPage() {
  settings = await loadAndApplySettings();
  await loadCustomers();
  
  document.getElementById('search').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    const filtered = allCustomers.filter(c => 
      (c.name || '').toLowerCase().includes(q) || 
      (c.phone || '').toLowerCase().includes(q)
    );
    renderCustomers(filtered);
  });
}

async function loadCustomers() {
  try {
    allCustomers = await API.get('/api/customers');
    renderCustomers(allCustomers);
  } catch (err) {
    document.getElementById('customers-list').innerHTML = `<p style="color:red; text-align:center;">❌ ${err.message}</p>`;
  }
}

function renderCustomers(customers) {
  const container = document.getElementById('customers-list');
  if (customers.length === 0) {
    container.innerHTML = '<p style="text-align:center; color:#666;">Nessun cliente trovato.</p>';
    return;
  }

  const now = new Date();

  container.innerHTML = customers.map(c => {
    const hasOrders = c.order_count > 0;
    let isDormant = false;
    let lastOrderText = 'Nessun ordine';

    if (hasOrders && c.last_order_date) {
      const lastDate = new Date(c.last_order_date);
      const diffTime = Math.abs(now - lastDate);
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      
      if (diffDays > 30) {
        isDormant = true;
        lastOrderText = `${diffDays} giorni fa`;
      } else if (diffDays === 0) {
        lastOrderText = 'Oggi';
      } else if (diffDays === 1) {
        lastOrderText = 'Ieri';
      } else {
        lastOrderText = `${diffDays} giorni fa`;
      }
    }

    const totalSpent = formatPrice(c.total_spent_cents, settings.valuta || '€');

    // Prepara il messaggio WhatsApp (solo per cellulari italiani)
    let waLink = '#';
    if (c.phone) {
      // Rimuove spazi, trattini, ecc. e mantiene solo i numeri
      let cleanPhone = c.phone.replace(/[^0-9]/g, '');
      // Se inizia con 3 (cellulare italiano), aggiunge il prefisso 39
      if (cleanPhone.startsWith('3')) {
        cleanPhone = '39' + cleanPhone;
      }
      
      const msg = encodeURIComponent(`Ciao ${c.name}! È da un po' che non ti vediamo. Ti va una buona pizza questo weekend? 🍕`);
      waLink = `https://wa.me/${cleanPhone}?text=${msg}`;
    }

    return `
      <div class="customer-card ${isDormant ? 'dormant' : ''}">
        <div class="customer-info">
          <h3>
            ${escapeHtml(c.name)}
            ${isDormant ? '<span class="badge-dormant">DORMIENTE</span>' : ''}
          </h3>
          <p>📞 ${escapeHtml(c.phone || 'Nessun telefono')} · 📍 ${escapeHtml(c.address || 'Nessun indirizzo')}</p>
        </div>
        
        <div class="customer-stats">
          <div class="stat-item">
            <span>Ordini</span>
            <strong>${c.order_count}</strong>
          </div>
          <div class="stat-item">
            <span>Totale Speso</span>
            <strong>${totalSpent}</strong>
          </div>
          <div class="stat-item">
            <span>Ultimo Ordine</span>
            <strong style="font-size:0.9rem; color:${isDormant ? '#d32f2f' : '#222'};">${lastOrderText}</strong>
          </div>
        </div>

        ${c.phone && cleanPhoneForWa(c.phone) ? `
          <div>
            <a href="${waLink}" target="_blank" class="whatsapp-btn">
              💬 WhatsApp
            </a>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

function cleanPhoneForWa(phone) {
  const clean = phone.replace(/[^0-9]/g, '');
  return clean.startsWith('3') || clean.length > 9; 
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

initCustomersPage();```

### FILE: public/js/driver.js
```
let settings = {};

async function initDriver() {
  settings = await loadAndApplySettings();
  const me = await API.get('/api/me');
  if (!me.authenticated || me.user.role !== 'fattorino') { window.location.href = '/login.html'; return; }
  document.getElementById('user-info').textContent = `👤 ${me.user.name}`;
  await loadOrders();
  setInterval(loadOrders, 15000);
}

async function loadOrders() {
  try {
    const orders = await API.get('/api/driver/orders');
    renderOrders(orders);
  } catch (err) { console.error(err); }
}

function buildMapsUrl(address) {
  // Google Maps Directions API v1 (link pubblico, gratis, no key)
  // destination = indirizzo; l'app/browser calcola la strada più veloce
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(address);
}

function renderOrders(orders) {
  const container = document.getElementById('orders-list');
  if (orders.length === 0) {
    container.innerHTML = '<p style="text-align:center; color:#666; padding:2rem;">Nessuna consegna al momento.</p>';
    return;
  }
  container.innerHTML = orders.map(o => {
    const items = o.items.map(i => `<div>${i.quantity}× ${escapeHtml(i.menu_item_name)}</div>`).join('');
    const hasAddress = o.delivery_address && o.delivery_address.trim() !== '';
    const mapsUrl = hasAddress ? buildMapsUrl(o.delivery_address) : null;
    return `
      <div class="driver-order">
        <div class="driver-order-header">
          <span>Ordine #${o.id}</span>
          <span>${formatPrice(o.total_cents, settings.valuta || '€')}</span>
        </div>
        <div class="driver-address">
          📍 <strong>Indirizzo:</strong> ${escapeHtml(o.delivery_address || 'Ritiro in pizzeria')}<br>
          ${o.customer_name ? `👤 ${escapeHtml(o.customer_name)}` : ''}
        </div>
        ${mapsUrl ? `
          <a href="${mapsUrl}" target="_blank" rel="noopener" class="maps-btn"
             style="display:block; text-align:center; background:#1976d2; color:white; text-decoration:none;
                    padding:0.8rem; border-radius:var(--raggio); font-weight:700; margin-bottom:0.8rem; font-size:1rem;">
            🗺️ Apri in Google Maps
          </a>
        ` : ''}
        <div style="font-size:0.9rem; color:#444; margin-bottom:0.8rem;">${items}</div>
        <div class="driver-actions">
          ${o.status === 'pronto' ? `<button onclick="updateStatus(${o.id}, 'in_consegna')" style="background:#ff9800;">Inizia Consegna</button>` : ''}
          ${o.status === 'in_consegna' ? `<button onclick="updateStatus(${o.id}, 'completato')" style="background:#2e7d32;">Segna come Consegnato</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

async function updateStatus(id, status) {
  try {
    await API.patch(`/api/driver/orders/${id}/status`, { status });
    await loadOrders();
    showMessage('✅ Stato aggiornato.', 'success');
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function logout() { try { await API.post('/api/logout'); window.location.href = '/login.html'; } catch (err) { console.error(err); } }
function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 3000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
initDriver();
```

### FILE: public/js/drivers.js
```
let drivers = [];

async function initDrivers() {
  await loadAndApplySettings();
  await loadDrivers();
  document.getElementById('driver-form').addEventListener('submit', handleSave);
}

async function loadDrivers() {
  try {
    drivers = await API.get('/api/drivers');
    renderDrivers();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderDrivers() {
  const container = document.getElementById('drivers-list');
  if (drivers.length === 0) {
    container.innerHTML = '<p style="color:#666;">Nessun fattorino registrato. Aggiungine uno qui sopra!</p>';
    return;
  }
  container.innerHTML = drivers.map(d => `
    <div class="driver-row ${d.is_active ? '' : 'inactive'}">
      <div>
        <strong>${escapeHtml(d.name)}</strong>
        <span class="status-badge ${d.is_active ? 'status-active' : 'status-inactive'}">${d.is_active ? 'Attivo' : 'Disattivato'}</span><br>
        <span style="color:#666; font-size:0.9rem;">${d.phone ? '📞 ' + escapeHtml(d.phone) : 'Nessun telefono'}</span>
      </div>
      <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
        <button onclick="toggleActive(${d.id}, ${d.is_active})" style="background:${d.is_active ? '#ff9800' : '#2e7d32'}; padding:0.4rem 0.8rem; font-size:0.85rem;">
          ${d.is_active ? 'Disattiva' : 'Riattiva'}
        </button>
        <button onclick="editDriver(${d.id})" style="background:#1976d2; padding:0.4rem 0.8rem; font-size:0.85rem;">Modifica</button>
        <button onclick="deleteDriver(${d.id})" style="background:#d32f2f; padding:0.4rem 0.8rem; font-size:0.85rem;">Elimina</button>
      </div>
    </div>
  `).join('');
}

async function handleSave(e) {
  e.preventDefault();
  const id = document.getElementById('d-id').value;
  const name = document.getElementById('d-name').value.trim();
  const phone = document.getElementById('d-phone').value.trim();
  if (!name) { showMessage('❌ Il nome è obbligatorio.', 'error'); return; }
  try {
    if (id) { await API.put(`/api/drivers/${id}`, { name, phone }); showMessage('✅ Fattorino modificato.', 'success'); }
    else { await API.post('/api/drivers', { name, phone }); showMessage('✅ Fattorino aggiunto.', 'success'); }
    resetForm();
    await loadDrivers();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function editDriver(id) {
  const d = drivers.find(x => x.id === id);
  if (!d) return;
  document.getElementById('d-id').value = d.id;
  document.getElementById('d-name').value = d.name;
  document.getElementById('d-phone').value = d.phone || '';
  document.getElementById('form-title').textContent = '✏️ Modifica fattorino';
  document.getElementById('d-submit').textContent = 'Salva Modifiche';
  document.getElementById('d-cancel').style.display = 'inline-block';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetForm() {
  document.getElementById('driver-form').reset();
  document.getElementById('d-id').value = '';
  document.getElementById('form-title').textContent = '➕ Aggiungi un fattorino';
  document.getElementById('d-submit').textContent = 'Aggiungi Fattorino';
  document.getElementById('d-cancel').style.display = 'none';
}

async function toggleActive(id, current) {
  try {
    await API.patch(`/api/drivers/${id}/active`, { is_active: !current });
    await loadDrivers();
    showMessage(current ? '🔕 Fattorino disattivato.' : '🔔 Fattorino riattivato.', 'success');
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function deleteDriver(id) {
  if (!confirm('Eliminare questo fattorino? Se ha già consegnato ordini, non sarà possibile: in quel caso disattivalo.')) return;
  try {
    await API._req('DELETE', `/api/drivers/${id}`);
    await loadDrivers();
    showMessage('🗑️ Fattorino eliminato.', 'success');
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 4000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initDrivers();
```

### FILE: public/js/home.js
```
async function initHome() {
  await loadAndApplySettings();
  try {
    const me = await API.get('/api/me');
    if (!me.authenticated) { window.location.href = '/login.html'; return; }
    const roleLabel = { admin: 'Titolare', cassa: 'Cassa', cucina: 'Cucina', fattorino: 'Fattorino' }[me.user.role] || me.user.role;
    document.getElementById('user-info').textContent = `👤 ${me.user.name} (${roleLabel})`;
    if (me.user.role === 'cucina') { window.location.href = '/kitchen.html'; return; }
    if (me.user.role === 'fattorino') { window.location.href = '/driver.html'; return; }
    renderCards(me.user.role);
    // Banner sicurezza se password di default
    if (me.user.username === 'admin') {
      const banner = document.createElement('div');
      banner.style.cssText = 'background:#fff3e0; border-left:4px solid #ff9800; padding:1rem; margin-bottom:1rem; border-radius:8px; font-size:0.95rem;';
      banner.innerHTML = '⚠️ <strong>Sicurezza:</strong> stai usando l\'utente <code>admin</code> con password di default. <a href="/users.html" style="color:#e65100; font-weight:700;">Cambiala subito</a> prima di esporre il server a Internet.';
      document.querySelector('main').prepend(banner);
    }
  } catch (err) { console.error(err); }
}

function renderCards(role) {
  const container = document.getElementById('home-cards');
  let html = '';
  if (role === 'admin' || role === 'cassa') {
    html += `<a href="/new-order.html" class="card"><span class="card-icon">📝</span><h2>Nuovo ordine</h2><p>Inserisci un ordine</p></a>`;
    html += `<a href="/cassa.html" class="card"><span class="card-icon">💰</span><h2>Cassa</h2><p>Incassa e chiudi turno</p></a>`;
    html += `<a href="/comande.html" class="card"><span class="card-icon">🖨️</span><h2>Stazione Comande</h2><p>Stampa le comande</p></a>`;
    html += `<a href="/orders.html" class="card"><span class="card-icon">📋</span><h2>Ordini</h2><p>Storico e fattorini</p></a>`;
  }
  html += `<a href="/kitchen.html" class="card"><span class="card-icon">🍳</span><h2>Cucina</h2><p>Ordini da preparare</p></a>`;
  if (role === 'admin' || role === 'cassa') {
    html += `<a href="/customers.html" class="card"><span class="card-icon">👥</span><h2>Clienti</h2><p>Fidelizzazione</p></a>`;
  }
  if (role === 'admin') {
    html += `<a href="/drivers.html" class="card"><span class="card-icon">🛵</span><h2>Fattorini</h2><p>Gestisci il team consegne</p></a>`;
    html += `<a href="/menu.html" class="card"><span class="card-icon">🍕</span><h2>Menù</h2><p>Piatti e prezzi</p></a>`;
    html += `<a href="/warehouse.html" class="card"><span class="card-icon">📦</span><h2>Magazzino</h2><p>Ingredienti e scorte</p></a>`;
    html += `<a href="/report.html" class="card"><span class="card-icon">📊</span><h2>Report</h2><p>Incassi e margini</p></a>`;
    html += `<a href="/users.html" class="card"><span class="card-icon">🔐</span><h2>Utenti</h2><p>Gestisci accessi</p></a>`;
    html += `<a href="/settings.html" class="card"><span class="card-icon">⚙️</span><h2>Impostazioni</h2><p>Colori e preferenze</p></a>`;
  }
  container.innerHTML = html;
}

async function logout() {
  try { await API.post('/api/logout'); window.location.href = '/login.html'; } catch (err) { console.error(err); }
}

initHome();
```

### FILE: public/js/kitchen.js
```
let settings = {};
let refreshInterval;
let lastNewCount = -1;
let audioEnabled = true;
let audioCtx = null;
let allOrders = [];

async function initKitchen() {
  settings = await loadAndApplySettings();
  await loadOrders();
  refreshInterval = setInterval(loadOrders, 5000);
  document.addEventListener('click', () => { if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch(e) {} } }, { once: true });
}

function playNewOrderSound() {
  if (!audioEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    [0, 0.3].forEach(d => { const o = audioCtx.createOscillator(); const g = audioCtx.createGain(); o.connect(g); g.connect(audioCtx.destination); o.frequency.value = 880; o.type = 'sine'; g.gain.setValueAtTime(0.3, audioCtx.currentTime + d); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + d + 0.2); o.start(audioCtx.currentTime + d); o.stop(audioCtx.currentTime + d + 0.2); });
  } catch (e) { console.error(e); }
}

function flashScreen() { document.body.style.transition = 'background 0.4s'; document.body.style.background = '#fff3e0'; setTimeout(() => { document.body.style.background = ''; }, 1000); }
function toggleAudio() { audioEnabled = !audioEnabled; const b = document.getElementById('audio-toggle'); if (b) b.textContent = audioEnabled ? '🔔 Audio ON' : '🔕 Audio OFF'; }

async function loadOrders() {
  try {
    allOrders = await API.get('/api/kitchen/orders');
    const newCount = allOrders.filter(o => o.status === 'nuovo').length;
    if (lastNewCount !== -1 && newCount > lastNewCount) { playNewOrderSound(); flashScreen(); }
    lastNewCount = newCount;
    document.title = newCount > 0 ? `(${newCount}) 🔴 NUOVI · Cucina` : '🍳 Cucina';
    renderOrders(allOrders);
  } catch (err) { console.error(err); }
}

function renderOrders(orders) {
  const cNew = document.getElementById('col-new'); const cPrep = document.getElementById('col-preparing'); const cReady = document.getElementById('col-ready');
  const bySt = { nuovo: [], in_preparazione: [], pronto: [] };
  for (const o of orders) if (bySt[o.status]) bySt[o.status].push(o);
  cNew.innerHTML = bySt.nuovo.length === 0 ? '<div class="empty-col">Nessun ordine da preparare</div>' : bySt.nuovo.map(o => renderCard(o)).join('');
  cPrep.innerHTML = bySt.in_preparazione.length === 0 ? '<div class="empty-col">Nessun ordine in preparazione</div>' : bySt.in_preparazione.map(o => renderCard(o)).join('');
  cReady.innerHTML = bySt.pronto.length === 0 ? '<div class="empty-col">Nessun ordine pronto</div>' : bySt.pronto.map(o => renderCard(o)).join('');
}

function scheduledBadge(order) {
  if (!order.scheduled_for) return '';
  const dateStr = order.scheduled_for.substring(0, 10); const timeStr = order.scheduled_for.substring(11, 16);
  const [y, mo, d] = dateStr.split('-').map(Number); const [h, mi] = timeStr.split(':').map(Number);
  const schedDt = new Date(y, mo - 1, d, h, mi);
  const now = new Date(); const diffMin = Math.floor((schedDt - now) / 60000);
  const today = new Date().toISOString().substring(0, 10);
  let label = timeStr; let bg = '#1976d2';
  if (dateStr !== today) { label = `${d}/${mo} ${timeStr}`; }
  else if (diffMin < 0) { label = `${timeStr} (${Math.abs(diffMin)}min fa)`; bg = '#c62828'; }
  else if (diffMin < 15) { label = `${timeStr} (tra ${diffMin}min)`; bg = '#e65100'; }
  return `<span style="background:${bg}; color:white; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.75rem; font-weight:700;">⏰ ${label}</span>`;
}

function renderCard(order) {
  const t = new Date(order.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const typeLabel = { asporto: '🏃 Asporto', consegna: '🛵 Consegna', al_tavolo: '🍽️ Al tavolo' }[order.order_type] || order.order_type;
  let cardCls = ''; let actionBtn = '';
  if (order.status === 'nuovo') actionBtn = `<button onclick="changeStatus(${order.id}, 'in_preparazione')" style="background: #ff9800;">Inizia preparazione</button>`;
  else if (order.status === 'in_preparazione') { cardCls = 'preparing'; actionBtn = `<button onclick="changeStatus(${order.id}, 'pronto')" style="background: #2e7d32;">Segna come Pronto</button>`; }
  else if (order.status === 'pronto') { cardCls = 'ready'; actionBtn = `<button onclick="changeStatus(${order.id}, 'completato')" style="background: #1976d2;">Completato</button>`; }
  const itemsHtml = order.items.map(i => {
    let modsHtml = '';
    if (i.modifiers && i.modifiers.length > 0) modsHtml = '<div style="margin-left:1.5rem; margin-top:0.2rem;">' + i.modifiers.map(m => m.action === 'add' ? `<div style="color:#2e7d32; font-weight:700; font-size:0.9rem;">+ EXTRA ${escapeHtml(m.ingredient_name)}</div>` : m.action === 'remove' ? `<div style="color:#d32f2f; font-weight:700; font-size:0.9rem;">- SENZA ${escapeHtml(m.ingredient_name)}</div>` : '').join('') + '</div>';
    return `<div class="item-row" style="flex-direction: column; align-items: flex-start; padding: 0.5rem 0; border-bottom: 1px dashed #eee;"><div style="display:flex; justify-content:space-between; width:100%;"><span style="font-size:1rem;"><span class="item-qty">${i.quantity}×</span> ${escapeHtml(i.menu_item_name)}</span>${i.notes ? `<span style="color:#d32f2f; font-size:0.85rem; font-style:italic;">(${escapeHtml(i.notes)})</span>` : ''}</div>${modsHtml}</div>`;
  }).join('');
  return `<div class="order-card ${cardCls}">
    <div class="order-header"><span>Ordine #${order.id} ${scheduledBadge(order)}</span><span>${t}</span></div>
    <div class="order-meta">${typeLabel} ${order.customer_name ? '· ' + escapeHtml(order.customer_name) : ''}${order.notes ? `<br><strong>Note:</strong> ${escapeHtml(order.notes)}` : ''}</div>
    <div class="order-items">${itemsHtml}</div>
    <div class="actions">${actionBtn}<button class="print-btn" onclick="printTicketById(${order.id})" title="Stampa">🖨️</button></div>
  </div>`;
}

async function changeStatus(orderId, newStatus) { try { await API.patch(`/api/orders/${orderId}/status`, { status: newStatus }); await loadOrders(); } catch (err) { alert(err.message); } }

const TICKET_CSS = `@page { margin: 8mm; } * { box-sizing: border-box; } body { background: #fff; } .ticket { font-family: 'Courier New', Consolas, monospace; font-size: 13px; max-width: 320px; margin: 0 auto; padding: 8px; color: #000; page-break-after: always; } .ticket:last-child { page-break-after: auto; } .ticket h1 { font-size: 18px; text-align: center; margin: 0 0 6px; border-bottom: 2px solid #000; padding-bottom: 6px; letter-spacing: 1px; } .ticket .meta { text-align: center; margin-bottom: 10px; font-size: 11px; line-height: 1.5; } .ticket .meta strong { font-size: 13px; } .ticket .items { border-top: 1px dashed #000; padding-top: 6px; } .ticket .item { padding: 5px 0; border-bottom: 1px dotted #666; font-size: 13px; } .ticket .item .qty { font-weight: bold; font-size: 14px; } .ticket .item .note { font-style: italic; font-size: 11px; } .ticket .mods { margin-left: 18px; margin-top: 3px; font-weight: bold; font-size: 12px; } .ticket .notes-box { margin-top: 10px; padding: 6px; border: 2px solid #000; font-weight: bold; font-size: 12px; } .ticket .footer { text-align: center; margin-top: 12px; border-top: 2px solid #000; padding-top: 6px; font-size: 10px; } .no-print { text-align: center; padding: 10px; background: #f0f0f0; margin-bottom: 10px; border-radius: 4px; } .no-print button { padding: 8px 14px; font-size: 14px; cursor: pointer; margin: 0 3px; border: 1px solid #ccc; border-radius: 4px; background: #fff; } @media print { .no-print { display: none !important; } .ticket { max-width: none; } }`;

function generateTicketBody(order) {
  const time = new Date(order.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const dateStr = new Date(order.created_at).toLocaleDateString('it-IT');
  const typeLabel = { asporto: 'ASPORTO', consegna: 'CONSEGNA', al_tavolo: 'AL TAVOLO' }[order.order_type] || order.order_type;
  const schedLine = order.scheduled_for ? `<br>⏰ <strong>PER LE ${order.scheduled_for.substring(11, 16)}</strong>` : '';
  const itemsHtml = order.items.map(i => {
    let mHtml = '';
    if (i.modifiers && i.modifiers.length > 0) mHtml = '<div class="mods">' + i.modifiers.map(m => m.action === 'add' ? `+ EXTRA ${escapeHtml(m.ingredient_name)}` : m.action === 'remove' ? `- SENZA ${escapeHtml(m.ingredient_name)}` : '').join('<br>') + '</div>';
    const nHtml = i.notes ? ` <span class="note">(${escapeHtml(i.notes)})</span>` : '';
    return `<div class="item"><span class="qty">${i.quantity}×</span> ${escapeHtml(i.menu_item_name)}${nHtml}${mHtml}</div>`;
  }).join('');
  return `<h1>🍕 ORDINE #${order.id}</h1><div class="meta">${dateStr} · ore ${time}${schedLine}<br><strong>${typeLabel}</strong>${order.customer_name ? '<br>👤 ' + escapeHtml(order.customer_name) : ''}${order.delivery_address ? '<br>📍 ' + escapeHtml(order.delivery_address) : ''}</div><div class="items">${itemsHtml}</div>${order.notes ? '<div class="notes-box">⚠️ NOTE: ' + escapeHtml(order.notes) + '</div>' : ''}<div class="footer">— Comanda #${order.id} —</div>`;
}

function printTickets(orders, title) {
  if (orders.length === 0) { alert('Nessun ordine da stampare.'); return; }
  const win = window.open('', '_blank', 'width=450,height=750');
  if (!win) { alert('Consenti i popup per questo sito.'); return; }
  const ticketsHtml = orders.map(o => `<div class="ticket">${generateTicketBody(o)}</div>`).join('');
  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${title}</title><style>${TICKET_CSS}</style></head><body><div class="no-print"><button onclick="window.print()">🖨️ Stampa</button><button onclick="window.close()">✕ Chiudi</button></div>${ticketsHtml}</body></html>`);
  win.document.close();
  setTimeout(() => { win.focus(); win.print(); }, 500);
}

function printTicketById(id) { const o = allOrders.find(x => x.id === id); if (o) printTickets([o], `Comanda #${o.id}`); }
function printAllNew() { const n = allOrders.filter(o => o.status === 'nuovo'); if (n.length === 0) { alert('Nessun ordine nuovo.'); return; } printTickets(n, `${n.length} comande nuove`); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initKitchen();
```

### FILE: public/js/menu.js
```
let currentSettings = {};
let allItems = [];
let allIngredients = [];
let allCategories = [];

async function initMenuPage() {
  currentSettings = await loadAndApplySettings();
  await Promise.all([loadCategories(), loadIngredients(), loadMenu()]);
  document.getElementById('item-form').addEventListener('submit', handleSave);
  document.getElementById('cancel-btn').addEventListener('click', resetForm);
}

async function loadCategories() { try { allCategories = await API.get('/api/categories'); renderCategorySelect(); } catch(e){} }
function renderCategorySelect() {
  const sel = document.getElementById('category'); const cur = sel.value;
  sel.innerHTML = '<option value="">Scegli categoria...</option>' + allCategories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  if (cur && allCategories.some(c => String(c.id) === cur)) sel.value = cur;
}

async function loadIngredients() { try { allIngredients = await API.get('/api/ingredients'); } catch(e){} }
async function loadMenu() {
  try { allItems = await API.get('/api/menu'); renderMenu(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderMenu() {
  const container = document.getElementById('menu-list');
  if (allItems.length === 0) { container.innerHTML = '<p style="text-align:center; color:#666;">Nessun piatto.</p>'; return; }
  const byCategory = {};
  for (const it of allItems) { const catName = it.category_name || 'Senza Categoria'; (byCategory[catName] = byCategory[catName] || []).push(it); }
  let html = '';
  for (const [cat, items] of Object.entries(byCategory)) {
    html += `<div class="section"><h2>${escapeHtml(cat)}</h2>`;
    for (const it of items) {
      const prezzo = formatPrice(it.price_cents, currentSettings.valuta || '€');
      const esaurito = !it.is_available;
      html += `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:0.7rem 0; border-bottom:1px solid var(--colore-bordo); gap:0.5rem; flex-wrap:wrap;">
          <div style="flex:1; min-width:180px;">
            <strong>${escapeHtml(it.name)}</strong>
            ${esaurito ? '<span style="background:#ffebee; color:#d32f2f; padding:0.1rem 0.4rem; border-radius:4px; font-size:0.75rem; margin-left:0.4rem;">ESAURITO</span>' : ''}
            <div style="color:#666; font-size:0.88rem;">${escapeHtml(it.description || '')}</div>
          </div>
          <div style="font-weight:600; white-space:nowrap;">${prezzo}</div>
          <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
            <button onclick="openRecipe(${it.id})" style="background:#9c27b0; padding:0.4rem 0.7rem; font-size:0.85rem;">Ricetta</button>
            <button onclick="toggleAvailability(${it.id}, ${it.is_available})" style="background:${esaurito ? '#2e7d32' : '#ff9800'}; padding:0.4rem 0.7rem; font-size:0.85rem;">${esaurito ? 'Riattiva' : 'Esaurito'}</button>
            <button onclick="editItem(${it.id})" style="background:#1976d2; padding:0.4rem 0.7rem; font-size:0.85rem;">Modifica</button>
            <button onclick="deleteItem(${it.id})" style="background:#d32f2f; padding:0.4rem 0.7rem; font-size:0.85rem;">Elimina</button>
          </div>
        </div>`;
    }
    html += '</div>';
  }
  container.innerHTML = html;
}

async function handleSave(e) {
  e.preventDefault();
  const id = document.getElementById('item-id').value;
  const priceEuro = parseFloat(document.getElementById('price').value.replace(',', '.'));
  if (isNaN(priceEuro)) return showMessage('❌ Prezzo non valido.', 'error');
  const payload = { name: document.getElementById('name').value.trim(), description: document.getElementById('description').value.trim(), price_cents: Math.round(priceEuro * 100), category_id: parseInt(document.getElementById('category').value, 10) || null };
  try {
    if (id) { await API.put(`/api/menu/${id}`, payload); showMessage('✅ Modificato.', 'success'); }
    else { await API.post('/api/menu', payload); showMessage('✅ Aggiunto.', 'success'); }
    resetForm(); await loadMenu();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function editItem(id) {
  const it = allItems.find(x => x.id === id); if (!it) return;
  document.getElementById('item-id').value = it.id; document.getElementById('name').value = it.name; document.getElementById('description').value = it.description || ''; document.getElementById('price').value = (it.price_cents / 100).toFixed(2).replace('.', ','); document.getElementById('category').value = it.category_id || '';
  document.getElementById('form-title').textContent = '✏️ Modifica piatto'; document.getElementById('submit-btn').textContent = 'Salva'; document.getElementById('cancel-btn').style.display = 'inline-block'; window.scrollTo({ top: 0, behavior: 'smooth' });
}
function resetForm() { document.getElementById('item-form').reset(); document.getElementById('item-id').value = ''; document.getElementById('form-title').textContent = '➕ Aggiungi un piatto'; document.getElementById('submit-btn').textContent = 'Aggiungi piatto'; document.getElementById('cancel-btn').style.display = 'none'; }
async function toggleAvailability(id, cur) { await API.patch(`/api/menu/${id}/availability`, { is_available: !cur }); await loadMenu(); }
async function deleteItem(id) { if (!confirm('Eliminare questo piatto?')) return; try { await API._req('DELETE', `/api/menu/${id}`); await loadMenu(); } catch (err) { showMessage('❌ ' + err.message, 'error'); } }

// ------------------------------------------------------------
// RICETTE (CON UNITÀ DI MISURA)
// ------------------------------------------------------------
let currentRecipeItem = null; let currentRecipeData = [];

async function openRecipe(menuItemId) {
  const item = allItems.find(x => x.id === menuItemId); if (!item) return;
  currentRecipeItem = item;
  document.getElementById('recipe-title').textContent = `Ricetta: ${item.name}`;
  document.getElementById('recipe-modal').style.display = 'flex';
  try { currentRecipeData = await API.get(`/api/menu/${menuItemId}/recipe`); renderRecipe(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderRecipe() {
  const container = document.getElementById('recipe-body');
  let totalCostCents = 0;
  const rows = currentRecipeData.map(r => {
    const itemCost = Math.round((r.quantity / 1000) * r.cost_per_unit_cents);
    totalCostCents += itemCost;
    return `<div style="display:flex; justify-content:space-between; padding:0.5rem 0; border-bottom:1px solid #eee;">
        <span><strong>${escapeHtml(r.name)}</strong>: ${r.quantity} ${r.unit}</span>
        <span>${formatPrice(itemCost, currentSettings.valuta || '€')} <button onclick="removeIngredientFromRecipe(${r.ingredient_id})" style="background:#d32f2f; padding:0.2rem 0.5rem; font-size:0.7rem; margin-left:0.5rem;">X</button></span>
      </div>`;
  }).join('');

  const salePrice = currentRecipeItem.price_cents; const margin = salePrice - totalCostCents;
  
  // Genera le opzioni per la select (mostrando il nome e l'unità)
  const options = allIngredients.map(i => `<option value="${i.id}" data-unit="${i.unit}">${escapeHtml(i.name)} (${(i.cost_per_unit_cents/100).toFixed(2)}€/${i.unit === 'g' ? 'kg' : i.unit === 'ml' ? 'litro' : 'pz'})</option>`).join('');

  container.innerHTML = `
    ${rows || '<p style="color:#666;">Nessun ingrediente in questa ricetta.</p>'}
    <div style="margin-top:1rem; background:#fafafa; padding:1rem; border-radius:8px;">
      <div style="display:flex; justify-content:space-between; margin-bottom:0.5rem;"><strong>Costo Ingredienti:</strong> <span style="color:#d32f2f;">${formatPrice(totalCostCents, currentSettings.valuta || '€')}</span></div>
      <div style="display:flex; justify-content:space-between; margin-bottom:0.5rem;"><strong>Prezzo di Vendita:</strong> <span style="color:#1976d2;">${formatPrice(salePrice, currentSettings.valuta || '€')}</span></div>
      <div style="display:flex; justify-content:space-between; border-top:2px solid #ddd; padding-top:0.5rem; font-size:1.1rem;"><strong>Margine Lordo:</strong> <strong style="color:${margin >= 0 ? '#2e7d32' : '#d32f2f'};">${formatPrice(margin, currentSettings.valuta || '€')} (${salePrice > 0 ? Math.round((margin / salePrice) * 100) : 0}%)</strong></div>
    </div>
    <div style="margin-top:1.5rem;">
      <label style="font-weight:600; font-size:0.9rem;">Aggiungi ingrediente:</label>
      <div style="display:flex; gap:0.5rem; margin-top:0.3rem;">
        <select id="new-ing-select" style="flex:2; padding:0.5rem; border:1px solid #ccc; border-radius:4px;" onchange="updateUnitLabel()">
          <option value="">Scegli...</option>${options}
        </select>
        <input type="number" id="new-ing-qty" placeholder="Qtà" style="flex:1; padding:0.5rem; border:1px solid #ccc; border-radius:4px; width:60px;">
        <span id="unit-label" style="display:flex; align-items:center; font-weight:700; color:var(--colore-principale);">-</span>
        <button type="button" onclick="addIngredientToRecipe()" style="background:#2e7d32; padding:0.5rem 1rem;">Aggiungi</button>
      </div>
    </div>
    <button type="button" onclick="saveRecipe()" style="width:100%; margin-top:1rem; background:var(--colore-principale);">💾 Salva Ricetta</button>
  `;
}

function updateUnitLabel() {
  const sel = document.getElementById('new-ing-select');
  const opt = sel.options[sel.selectedIndex];
  const unitLabel = document.getElementById('unit-label');
  if (opt.value) {
    unitLabel.textContent = opt.dataset.unit; // es. 'g', 'ml', 'pz'
  } else {
    unitLabel.textContent = '-';
  }
}

function addIngredientToRecipe() {
  const sel = document.getElementById('new-ing-select'); const qty = document.getElementById('new-ing-qty');
  const ingId = parseInt(sel.value, 10); const quantity = parseInt(qty.value, 10);
  if (!ingId || !quantity || quantity <= 0) return showMessage('Quantità non valida.', 'error');
  const ing = allIngredients.find(i => i.id === ingId); if (!ing) return;
  const existing = currentRecipeData.find(r => r.ingredient_id === ingId);
  if (existing) existing.quantity += quantity;
  else currentRecipeData.push({ ingredient_id: ingId, name: ing.name, unit: ing.unit, quantity, cost_per_unit_cents: ing.cost_per_unit_cents });
  renderRecipe(); qty.value = ''; sel.value = ''; document.getElementById('unit-label').textContent = '-';
}

function removeIngredientFromRecipe(ingId) { currentRecipeData = currentRecipeData.filter(r => r.ingredient_id !== ingId); renderRecipe(); }
async function saveRecipe() { await API.post(`/api/menu/${currentRecipeItem.id}/recipe`, { items: currentRecipeData.map(r => ({ ingredient_id: r.ingredient_id, quantity: r.quantity })) }); showMessage('✅ Ricetta salvata!', 'success'); closeRecipe(); }
function closeRecipe() { document.getElementById('recipe-modal').style.display = 'none'; }

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 5000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initMenuPage();```

### FILE: public/js/migrate-categories.js
```
// migrate-categories.js
// Migrazione una tantum: aggiunge category_id a menu_items (se manca)
// e trasferisce i vecchi valori testuali nella nuova tabella categories.

const path = require('path');
const Database = require('better-sqlite3');

const db = new Database(path.join(__dirname, 'pizzeria.db'));
db.pragma('foreign_keys = ON');

// 1. Che colonne ha menu_items adesso?
const cols = db.prepare(`PRAGMA table_info(menu_items)`).all();
const hasCategoryId  = cols.some(c => c.name === 'category_id');
const hasOldCategory = cols.some(c => c.name === 'category');

console.log('📋 Colonne attuali di menu_items:');
console.log('   ' + cols.map(c => c.name).join(', '));
console.log('');

// 2. Se manca category_id, la aggiungiamo
if (!hasCategoryId) {
  console.log('➕ Aggiungo la colonna category_id a menu_items...');
  db.exec(`ALTER TABLE menu_items ADD COLUMN category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL`);
  console.log('✅ Colonna aggiunta.');
} else {
  console.log('✅ La colonna category_id esiste già.');
}

// 3. Se c'è ancora la vecchia colonna di testo, migriamo i dati
if (hasOldCategory) {
  console.log('');
  console.log('🔄 Migro i valori dalla vecchia colonna "category" a categories...');
  const oldCats = db.prepare(`SELECT DISTINCT category FROM menu_items WHERE category IS NOT NULL AND category != ''`).all();
  
  const insertCat = db.prepare(`INSERT OR IGNORE INTO categories (restaurant_id, name) VALUES (1, ?)`);
  const getCat    = db.prepare(`SELECT id FROM categories WHERE restaurant_id = 1 AND name = ?`);
  const updateItem = db.prepare(`UPDATE menu_items SET category_id = ? WHERE category = ?`);

  const migrate = db.transaction(() => {
    for (const row of oldCats) {
      insertCat.run(row.category);
      const cat = getCat.get(row.category);
      if (cat) updateItem.run(cat.id, row.category);
    }
  });
  migrate();
  console.log(`✅ Migrate ${oldCats.length} categorie: ${oldCats.map(r => r.category).join(', ')}`);
}

// 4. Report finale
console.log('');
const count = db.prepare(`SELECT COUNT(*) AS c FROM menu_items`).get().c;
const catCount = db.prepare(`SELECT COUNT(*) AS c FROM categories`).get().c;
console.log(`📊 Piatti in database: ${count}`);
console.log(`📊 Categorie in database: ${catCount}`);

const sample = db.prepare(`SELECT name, category_id FROM menu_items LIMIT 5`).all();
if (sample.length) {
  console.log('');
  console.log('👀 Anteprima piatti:');
  for (const r of sample) console.log(`   - ${r.name} (category_id: ${r.category_id ?? 'NULL'})`);
}

db.close();
console.log('');
console.log('🎉 Migrazione completata. Ora puoi riavviare il server.');```

### FILE: public/js/migrate-sort-order.js
```
const path = require('path');
const Database = require('better-sqlite3');
const db = new Database(path.join(__dirname, 'pizzeria.db'));

const cols = db.prepare("PRAGMA table_info(categories)").all();
if (!cols.some(c => c.name === 'sort_order')) {
  console.log("🛠️ Aggiunta della colonna 'sort_order'...");
  db.exec("ALTER TABLE categories ADD COLUMN sort_order INTEGER DEFAULT 0");
  
  const cats = db.prepare("SELECT id, name FROM categories").all();
  const update = db.prepare("UPDATE categories SET sort_order = ? WHERE id = ?");
  let order = 0;

  // Mettiamo "Pizze" per prima
  const pizze = cats.find(c => c.name.toLowerCase().includes('pizze'));
  if (pizze) update.run(order++, pizze.id);

  // Poi tutte le altre in ordine alfabetico (che è l'ordine attuale)
  for (const c of cats) {
    if (!pizze || c.id !== pizze.id) update.run(order++, c.id);
  }
  console.log("✅ Colonna aggiunta e categorie ordinate. 'Pizze' è la prima.");
} else {
  console.log("✅ La colonna 'sort_order' esiste già.");
}
db.close();```

### FILE: public/js/new-order.js
```
let settings = {};
let menuItems = [];
let customers = [];
let allIngredients = [];
let allCategories = [];
let timeSlots = [];
let selectedSlot = null;
let cart = [];
let orderType = 'asporto';
let activeCategoryId = null;

async function initNewOrder() {
  settings = await loadAndApplySettings();
  buildTypePicker();
  await loadCategories();
  await Promise.all([loadMenu(), loadCustomers(), loadIngredients(), loadTimeSlots()]);
  document.getElementById('customer-search').addEventListener('input', liveSearchCustomers);
  document.getElementById('nc-name').addEventListener('input', liveSearchNewCustomer);
  document.getElementById('nc-phone').addEventListener('input', liveSearchNewCustomer);
  document.getElementById('create-order-btn').addEventListener('click', createOrder);
}

async function loadTimeSlots() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const data = await API.get(`/api/time-slots?date=${today}`);
    timeSlots = data.slots;
    renderSlots();
  } catch (err) { console.error(err); }
}

function renderSlots() {
  const grid = document.getElementById('slot-grid');
  const info = document.getElementById('slot-info');
  if (!grid) return;
  if (timeSlots.length === 0) {
    grid.innerHTML = '<p style="color:#666;">Nessun orario disponibile. Controlla le Impostazioni.</p>';
    return;
  }
  const now = new Date(); const currentM = now.getHours() * 60 + now.getMinutes();
  grid.innerHTML = timeSlots.map(s => {
    const [h, m] = s.time.split(':').map(Number); const slotM = h * 60 + m;
    const isPast = slotM < currentM;
    const isSelected = selectedSlot && selectedSlot.time === s.time;
    let cls = isPast ? 'past' : s.color;
    if (isSelected) cls += ' selected';
    return `<button type="button" class="slot-btn ${cls}" ${isPast ? 'disabled' : ''} onclick="selectSlot('${s.time}')">
      <span class="time">${s.time}</span><span class="count">${s.occupied}/${s.capacity} 🍕</span>
    </button>`;
  }).join('');
  if (!selectedSlot) info.innerHTML = '<span style="color:#d32f2f;">⚠️ Seleziona un orario per continuare</span>';
  else {
    const s = timeSlots.find(x => x.time === selectedSlot.time);
    if (s) info.innerHTML = `Orario selezionato: <strong>${s.time}</strong> · ${s.available} pizze ancora disponibili`;
  }
}

function selectSlot(time) {
  const slot = timeSlots.find(x => x.time === time);
  if (!slot) return;
  if (slot.color === 'red') {
    const msg = `⚠️ ATTENZIONE\n\nQuesto slot è quasi pieno (${slot.occupied}/${slot.capacity} pizze).\n\nVuoi comunque procedere? Il cassiere può forzare il limite, ma la cucina potrebbe essere in difficoltà.`;
    if (!confirm(msg)) return;
  }
  selectedSlot = slot;
  renderSlots();
}

async function loadCategories() { try { allCategories = await API.get('/api/categories'); if (allCategories.length > 0) activeCategoryId = allCategories[0].id; renderCategoryFilters(); } catch(e){} }
async function loadIngredients() { try { allIngredients = await API.get('/api/ingredients'); } catch(e){} }
async function loadCustomers() { try { customers = await API.get('/api/customers'); } catch(e){} }

function buildTypePicker() {
  const container = document.getElementById('type-picker');
  const disponibili = [];
  if (settings.asporto_attivo === '1') disponibili.push({ value: 'asporto', label: '🏃 Asporto' });
  if (settings.consegne_attive === '1') disponibili.push({ value: 'consegna', label: '🛵 Consegna' });
  if (settings.al_tavolo_attivo === '1') disponibili.push({ value: 'al_tavolo', label: '🍽️ Al tavolo' });
  if (disponibili.length === 0) { container.innerHTML = '<p style="color:#d32f2f;">⚠️ Nessun servizio attivo.</p>'; return; }
  container.innerHTML = disponibili.map((d, i) => `<label><input type="radio" name="order-type" value="${d.value}" ${i === 0 ? 'checked' : ''}><span>${d.label}</span></label>`).join('');
  orderType = disponibili[0].value;
  container.querySelectorAll('input[name="order-type"]').forEach(r => r.addEventListener('change', e => { orderType = e.target.value; updateOrderTypeUI(); }));
  updateOrderTypeUI();
}

function updateOrderTypeUI() {
  const isConsegna = orderType === 'consegna';
  document.getElementById('address-section').style.display = isConsegna ? 'block' : 'none';
  document.getElementById('customer-section').style.display = (orderType === 'al_tavolo') ? 'none' : 'block';
  const ncAddrGroup = document.getElementById('nc-address-group');
  if (ncAddrGroup) ncAddrGroup.style.display = isConsegna ? 'block' : 'none';
}

async function loadMenu() { try { menuItems = await API.get('/api/menu'); renderMenu(); } catch (err) { showMessage('❌ ' + err.message, 'error'); } }

function renderCategoryFilters() {
  const container = document.getElementById('category-filters'); if (!container) return;
  let html = '';
  for (const cat of allCategories) html += `<button class="cat-btn ${activeCategoryId === cat.id ? 'active' : ''}" onclick="setCategory(${cat.id})">${escapeHtml(cat.name)}</button>`;
  html += `<button class="cat-btn ${activeCategoryId === null ? 'active' : ''}" onclick="setCategory(null)">Tutti</button>`;
  container.innerHTML = html;
}

function setCategory(id) { activeCategoryId = id; renderCategoryFilters(); renderMenu(); }

function renderMenu() {
  const grid = document.getElementById('menu-grid');
  let disponibili = menuItems.filter(m => m.is_available);
  if (activeCategoryId !== null) disponibili = disponibili.filter(m => m.category_id === activeCategoryId);
  if (disponibili.length === 0) { grid.innerHTML = '<p style="color:#666;">Nessun piatto in questa categoria.</p>'; return; }
  grid.innerHTML = disponibili.map(m => `<button type="button" class="menu-tile" onclick="addToCart(${m.id})"><span class="nome">${escapeHtml(m.name)}</span><span class="prezzo">${formatPrice(m.price_cents, settings.valuta || '€')}</span></button>`).join('');
}

function addToCart(id) {
  const item = menuItems.find(m => m.id === id); if (!item) return;
  cart.push({ cartId: 'c_' + Date.now() + Math.random().toString(36).substr(2, 5), menuItem: item, quantity: 1, modifiers: [], notes: '' });
  renderCart();
}

function changeQty(cartId, delta) { const row = cart.find(r => r.cartId === cartId); if (!row) return; row.quantity += delta; if (row.quantity <= 0) cart = cart.filter(r => r.cartId !== cartId); renderCart(); }
function getRowPrice(row) { let p = row.menuItem.price_cents; for (const m of row.modifiers) p += m.price_adjustment_cents; return p; }
function cartTotalCents() { return cart.reduce((s, r) => s + getRowPrice(r) * r.quantity, 0); }

function renderCart() {
  const container = document.getElementById('cart-items');
  const totalEl = document.getElementById('cart-total');
  const emptyEl = document.getElementById('cart-empty');
  if (cart.length === 0) { container.innerHTML = ''; totalEl.style.display = 'none'; emptyEl.style.display = 'block'; return; }
  emptyEl.style.display = 'none'; totalEl.style.display = 'flex';
  container.innerHTML = cart.map(r => {
    const price = getRowPrice(r); const hasMods = r.modifiers.length > 0;
    return `<div class="cart-row" style="flex-wrap: wrap;">
      <div style="flex: 1; min-width: 120px;">
        <div class="nome" style="font-weight:600; font-size:0.9rem;">${escapeHtml(r.menuItem.name)}</div>
        <div style="font-size:0.8rem; color:#666;">${formatPrice(price, settings.valuta || '€')} × ${r.quantity}</div>
        <div style="font-size:0.75rem; color:${hasMods ? '#9c27b0' : '#1976d2'}; cursor:pointer;" onclick="openCustomize('${r.cartId}')">✏️ ${hasMods ? 'Personalizzata' : 'Personalizza'}</div>
      </div>
      <div style="display:flex; align-items:center; gap:0.2rem;">
        <button class="qty-btn" onclick="changeQty('${r.cartId}', -1)">−</button>
        <span style="font-weight:600; min-width:1.2rem; text-align:center;">${r.quantity}</span>
        <button class="qty-btn" onclick="changeQty('${r.cartId}', +1)">+</button>
      </div>
    </div>`;
  }).join('');
  document.getElementById('cart-total-value').textContent = formatPrice(cartTotalCents(), settings.valuta || '€');
}

let currentCartRowId = null; let currentRecipe = [];

async function openCustomize(cartId) {
  const row = cart.find(r => r.cartId === cartId); if (!row) return;
  currentCartRowId = cartId;
  try { currentRecipe = await API.get(`/api/menu/${row.menuItem.id}/recipe`); } catch(e) { currentRecipe = []; }
  document.getElementById('customize-modal').style.display = 'flex';
  document.getElementById('customize-title').textContent = `Personalizza: ${row.menuItem.name}`;
  renderCustomizeOptions(row);
}

function renderCustomizeOptions(row) {
  const container = document.getElementById('customize-ingredients');
  container.innerHTML = allIngredients.map(ing => {
    const inRecipe = currentRecipe.find(r => r.ingredient_id === ing.id);
    const mod = row.modifiers.find(m => m.ingredient_id === ing.id);
    const isChecked = inRecipe ? (!mod || mod.action !== 'remove') : (!!mod && mod.action === 'add');
    return `<label style="display:flex; align-items:center; gap:0.5rem; cursor:pointer; padding:0.5rem; border:1px solid #eee; border-radius:4px;">
      <input type="checkbox" data-id="${ing.id}" data-base="${inRecipe ? 'true' : 'false'}" ${isChecked ? 'checked' : ''} style="width:20px; height:20px;">
      <span>${escapeHtml(ing.name)} ${inRecipe ? '<span style="color:#666; font-size:0.8rem;">(Base)</span>' : '<span style="color:#2e7d32; font-weight:600; font-size:0.8rem;">(+1,00 €)</span>'}</span>
    </label>`;
  }).join('');
}

function saveCustomization() {
  const row = cart.find(r => r.cartId === currentCartRowId); if (!row) return;
  const cbs = document.querySelectorAll('#customize-ingredients input[type="checkbox"]');
  const newMods = [];
  for (const cb of cbs) {
    const ingId = parseInt(cb.dataset.id, 10); const isBase = cb.dataset.base === 'true';
    if (isBase && !cb.checked) newMods.push({ ingredient_id: ingId, action: 'remove', price_adjustment_cents: 0 });
    else if (!isBase && cb.checked) newMods.push({ ingredient_id: ingId, action: 'add', price_adjustment_cents: 100 });
  }
  row.modifiers = newMods; renderCart(); closeCustomize();
}
function closeCustomize() { document.getElementById('customize-modal').style.display = 'none'; }

function liveSearchCustomers(e) {
  const q = e.target.value.toLowerCase().trim();
  const container = document.getElementById('customer-results');
  if (!q) { container.innerHTML = ''; return; }
  const matches = customers.filter(c => (c.name || '').toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q)).slice(0, 5);
  if (matches.length === 0) { container.innerHTML = '<p style="color:#666; font-size:0.85rem; padding:0.3rem;">Nessun cliente trovato.</p>'; return; }
  container.innerHTML = matches.map(c => `<div onclick="selectCustomerById(${c.id})" style="background:white; border:1px solid var(--colore-bordo); border-radius:6px; padding:0.6rem; margin-bottom:0.3rem; cursor:pointer;"><strong>${escapeHtml(c.name)}</strong>${c.phone ? ' · ' + escapeHtml(c.phone) : ''}${c.address ? '<br><small style="color:#666;">' + escapeHtml(c.address) + '</small>' : ''}</div>`).join('');
}

function liveSearchNewCustomer() {
  const nameQ = document.getElementById('nc-name').value.trim().toLowerCase();
  const phoneQ = document.getElementById('nc-phone').value.trim().toLowerCase();
  const container = document.getElementById('nc-live-results');
  if (!nameQ && !phoneQ) { container.innerHTML = ''; return; }
  const matches = customers.filter(c => {
    const n = nameQ && (c.name || '').toLowerCase().includes(nameQ);
    const p = phoneQ && (c.phone || '').toLowerCase().includes(phoneQ);
    return n || p;
  }).slice(0, 3);
  if (matches.length === 0) { container.innerHTML = ''; return; }
  container.innerHTML = `<div style="background:#fff3e0; border:1px solid #ff9800; border-radius:4px; padding:0.5rem; margin-top:0.3rem; margin-bottom:0.5rem;"><div style="font-size:0.85rem; font-weight:600; color:#e65100; margin-bottom:0.3rem;">⚠️ Clienti simili:</div>${matches.map(c => `<div onclick="selectCustomerById(${c.id})" style="background:white; border:1px solid #eee; padding:0.4rem; border-radius:4px; margin-bottom:0.2rem; cursor:pointer; font-size:0.85rem; display:flex; justify-content:space-between;"><span><strong>${escapeHtml(c.name)}</strong> ${c.phone ? '· ' + escapeHtml(c.phone) : ''}</span><span style="color:#1976d2; font-weight:600;">Usa</span></div>`).join('')}</div>`;
}

function selectCustomerById(id) { const c = customers.find(x => x.id === id); if (c) selectCustomer(c); }

function selectCustomer(c) {
  document.getElementById('customer-select').value = c.id;
  if (c.address && orderType === 'consegna') document.getElementById('delivery-address').value = c.address;
  document.getElementById('selected-badge').innerHTML = `✅ Cliente: <strong>${escapeHtml(c.name)}</strong>${c.phone ? ' · ' + escapeHtml(c.phone) : ''} <button type="button" onclick="clearSelectedCustomer()" style="margin-left:0.5rem; background:#999; padding:0.25rem 0.7rem; font-size:0.8rem; border-radius:4px; border:none; color:white; cursor:pointer;">Cambia</button>`;
  document.getElementById('selected-badge').style.display = 'block';
  document.getElementById('customer-picker').style.display = 'none';
}

function clearSelectedCustomer() {
  document.getElementById('customer-select').value = '';
  document.getElementById('selected-badge').style.display = 'none';
  document.getElementById('customer-picker').style.display = 'block';
  document.getElementById('nc-name').value = ''; document.getElementById('nc-phone').value = ''; document.getElementById('nc-address').value = '';
  document.getElementById('nc-live-results').innerHTML = ''; document.getElementById('customer-search').value = ''; document.getElementById('customer-results').innerHTML = '';
}

async function saveOrSelectCustomer() {
  const name = document.getElementById('nc-name').value.trim();
  const phone = document.getElementById('nc-phone').value.trim();
  const address = document.getElementById('nc-address').value.trim();
  if (!name) { showMessage('❌ Il nome è obbligatorio.', 'error'); return; }
  if (orderType === 'consegna' && !phone) { showMessage('❌ Per una consegna il telefono è obbligatorio.', 'error'); return; }
  if (phone) {
    const clean = phone.replace(/[^0-9]/g, '');
    const match = customers.find(c => { const cp = (c.phone || '').replace(/[^0-9]/g, ''); return cp && cp === clean; });
    if (match) { selectCustomer(match); showMessage(`✅ Usato cliente esistente: ${match.name}`, 'success'); return; }
  }
  try { const c = await API.post('/api/customers', { name, phone, address }); await loadCustomers(); selectCustomer(c); showMessage(`✅ Cliente creato.`, 'success'); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function createOrder() {
  if (cart.length === 0) return showMessage('❌ Aggiungi almeno un piatto.', 'error');

  // BLOCCO 3B: per le consegne il cliente DEVE avere un telefono
  if (orderType === 'consegna') {
    const customerId = document.getElementById('customer-select').value;
    let hasPhone = false;
    if (customerId) {
      const c = customers.find(x => String(x.id) === String(customerId));
      if (c && c.phone && c.phone.trim()) hasPhone = true;
    }
    if (!hasPhone) {
      return showMessage('❌ Per una consegna il cliente deve avere un numero di telefono. Seleziona un cliente con telefono o inseriscilo nel form "Aggiungi nuovo cliente".', 'error');
    }
  }
  if (!selectedSlot) return showMessage('❌ Seleziona un orario per l\'ordine.', 'error');
  const customer_id = document.getElementById('customer-select').value || null;
  const delivery_address = document.getElementById('delivery-address').value.trim() || null;
  const notes = document.getElementById('order-notes').value.trim() || null;
  if (orderType === 'consegna' && !delivery_address && !customer_id) return showMessage('❌ Per una consegna serve l\'indirizzo.', 'error');
  const payload = { customer_id: customer_id ? parseInt(customer_id, 10) : null, order_type: orderType, delivery_address, notes, scheduled_for: selectedSlot.scheduled_for, items: cart.map(r => ({ menu_item_id: r.menuItem.id, quantity: r.quantity, notes: r.notes || null, modifiers: r.modifiers })) };
  try {
    const created = await API.post('/api/orders', payload);
    showMessage(`✅ Ordine #${created.id} per le ${selectedSlot.time}! Totale: ${formatPrice(created.total_cents, settings.valuta || '€')}`, 'success');
    cart = []; renderCart(); selectedSlot = null;
    document.getElementById('order-notes').value = ''; document.getElementById('delivery-address').value = '';
    clearSelectedCustomer();
    await loadTimeSlots();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 6000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
initNewOrder();
```

### FILE: public/js/orders.js
```
let settings = {};
let drivers = [];
let currentOrders = [];

async function initOrdersPage() {
  settings = await loadAndApplySettings();
  await loadDrivers();
  await loadOrders();
  document.getElementById('filter-status').addEventListener('change', loadOrders);
}

async function loadDrivers() { try { drivers = await API.get('/api/drivers?active=1'); } catch (err) { console.error(err); } }

async function loadOrders() {
  const status = document.getElementById('filter-status').value;
  const url = status ? `/api/orders?status=${status}` : '/api/orders';
  try { currentOrders = await API.get(url); renderOrders(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderOrders() {
  const container = document.getElementById('orders-list');
  if (currentOrders.length === 0) { container.innerHTML = '<p style="text-align:center; color:#666; padding:2rem;">Nessun ordine trovato.</p>'; return; }
  container.innerHTML = currentOrders.map(o => renderOrderCard(o)).join('');
}

function paymentBadge(order) {
  if (order.payment_status === 'pagato') return '<span style="background:#e8f5e9; color:#2e7d32; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.7rem; font-weight:700; margin-left:0.4rem;">✅ PAGATO</span>';
  if (order.payment_status === 'rimborsato') return '<span style="background:#eee; color:#666; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.7rem; font-weight:700; margin-left:0.4rem;">↩️ RIMBORSATO</span>';
  if (order.status === 'annullato') return '<span style="background:#eee; color:#666; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.7rem; font-weight:700; margin-left:0.4rem;">🗑️ ANNULLATO</span>';
  return '<span style="background:#fff3e0; color:#e65100; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.7rem; font-weight:700; margin-left:0.4rem;">⏳ DA INCASSARE</span>';
}

function renderOrderCard(order) {
  const date = new Date(order.created_at);
  const timeStr = date.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }) + ' ' + date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const typeLabels = { asporto: '🏃 Asporto', consegna: '🛵 Consegna', al_tavolo: '🍽️ Al tavolo' };
  const typeLabel = typeLabels[order.order_type] || order.order_type;
  const itemsHtml = order.items.map(i => `<div class="item-line"><span><strong>${i.quantity}×</strong> ${escapeHtml(i.menu_item_name)}</span><span>${formatPrice(i.unit_price_cents * i.quantity, settings.valuta || '€')}</span></div>`).join('');
  let driverHtml = '';
  if (order.order_type === 'consegna') {
    if (order.status === 'completato' || order.status === 'annullato') {
      driverHtml = `<div style="font-size:0.85rem; color:#666;">Fattorino: <strong>${order.driver_name ? escapeHtml(order.driver_name) : 'Nessuno'}</strong></div>`;
    } else {
      const options = drivers.map(d => `<option value="${d.id}" ${order.driver_id === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('');
      driverHtml = `<div style="margin-top: 0.8rem;"><label style="font-size:0.85rem; font-weight:600; display:block; margin-bottom:0.2rem;">Assegna fattorino:</label><select class="driver-select" onchange="assignDriver(${order.id}, this.value)"><option value="">— Da assegnare —</option>${options}</select></div>`;
    }
  }
  const schedBadge = order.scheduled_for ? `<span style="background:#1976d2; color:white; padding:0.15rem 0.4rem; border-radius:4px; font-size:0.75rem; font-weight:700; margin-left:0.4rem;">⏰ ${order.scheduled_for.substring(11,16)}</span>` : '';
  const payBadge = paymentBadge(order);
  const canCancel = order.status !== 'annullato' && order.payment_status !== 'pagato' && order.payment_status !== 'rimborsato';
  return `<div class="order-item ${order.status}">
    <div class="order-header">
      <div>
        <h3 class="order-title">Ordine #${order.id} <span class="badge ${order.status}">${order.status.replace('_', ' ')}</span> ${payBadge} ${schedBadge}</h3>
        <div class="order-time">${timeStr} · ${typeLabel} ${order.customer_name ? '· ' + escapeHtml(order.customer_name) : ''}</div>
      </div>
      <div class="order-total">${formatPrice(order.total_cents, settings.valuta || '€')}</div>
    </div>
    <div class="order-body">
      <div class="items-list">
        ${itemsHtml}
        ${order.notes ? `<div style="margin-top:0.5rem; color:#d32f2f; font-size:0.85rem;"><strong>Note:</strong> ${escapeHtml(order.notes)}</div>` : ''}
        ${order.delivery_address ? `<div style="margin-top:0.5rem; font-size:0.85rem; color:#666;"><strong>Indirizzo:</strong> ${escapeHtml(order.delivery_address)}</div>` : ''}
      </div>
      <div class="order-sidebar">
        ${driverHtml}
        ${canCancel ? `<button onclick="cancelOrder(${order.id})" style="margin-top:0.8rem; width:100%; background:#c62828; padding:0.5rem; font-size:0.85rem;">🗑️ Annulla ordine</button>` : ''}
      </div>
    </div>
  </div>`;
}

async function cancelOrder(orderId) {
  const reason = prompt('Motivo dell\'annullamento (opzionale):');
  if (reason === null) return;
  if (!confirm('Confermi l\'annullamento? L\'ordine non sarà più visibile in cucina.')) return;
  try {
    await API.post(`/api/orders/${orderId}/cancel`, { reason });
    showMessage('🗑️ Ordine annullato.', 'success');
    await loadOrders();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function assignDriver(orderId, driverId) {
  const payloadId = driverId ? parseInt(driverId, 10) : null;
  try { await API.patch(`/api/orders/${orderId}/driver`, { driver_id: payloadId }); showMessage(payloadId ? '✅ Fattorino assegnato.' : '🔄 Fattorino rimosso.', 'success'); await loadOrders(); } catch (err) { showMessage('❌ ' + err.message, 'error'); await loadOrders(); }
}

function exportOrdersCSV() { window.location.href = '/api/export/orders.csv'; }

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 4000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
initOrdersPage();
```

### FILE: public/js/report.js
```
let settings = {};

async function initReportPage() {
  settings = await loadAndApplySettings();
  const dateInput = document.getElementById('report-date');
  dateInput.value = new Date().toISOString().split('T')[0];
  dateInput.addEventListener('change', loadReport);
  await loadReport();
}

async function loadReport() {
  const date = document.getElementById('report-date').value;
  if (!date) return;
  try {
    const [salesData, paymentsData] = await Promise.all([
      API.get(`/api/reports/sales?date=${date}`),
      API.get(`/api/reports/payments?date=${date}`).catch(() => null)
    ]);
    renderReport(salesData);
    if (paymentsData) renderPayments(paymentsData);
  } catch (err) { console.error(err); alert('Errore nel caricamento.'); }
}

function renderReport(data) {
  const valuta = settings.valuta || '€';
  document.getElementById('stat-revenue').textContent = formatPrice(data.summary.total_revenue_cents, valuta);
  document.getElementById('stat-cost').textContent = formatPrice(data.summary.total_food_cost_cents, valuta);
  document.getElementById('stat-margin').textContent = formatPrice(data.summary.gross_margin_cents, valuta);
  document.getElementById('stat-margin-percent').textContent = `(${data.summary.margin_percent}% di guadagno)`;
  document.getElementById('stat-orders').textContent = data.summary.order_count;
  const topItemsContainer = document.getElementById('top-items-list');
  if (data.top_items.length === 0) topItemsContainer.innerHTML = '<p style="color:#666;">Nessun dato.</p>';
  else topItemsContainer.innerHTML = data.top_items.map(item => `<div class="list-row"><span><strong>${item.total_qty}×</strong> ${escapeHtml(item.name)}</span><span style="font-weight:600;">${formatPrice(item.total_revenue_cents, valuta)}</span></div>`).join('');
  const byTypeContainer = document.getElementById('by-type-list');
  if (data.by_type.length === 0) byTypeContainer.innerHTML = '<p style="color:#666;">Nessun dato.</p>';
  else {
    const typeLabels = { asporto: '🏃 Asporto', consegna: '🛵 Consegna', al_tavolo: '🍽️ Al tavolo' };
    byTypeContainer.innerHTML = data.by_type.map(t => `<div class="list-row"><span class="type-badge">${typeLabels[t.order_type] || t.order_type}</span><span>${t.count} ordini</span><span style="font-weight:600;">${formatPrice(t.revenue_cents, valuta)}</span></div>`).join('');
  }
}

// ============================================================
// SEZIONE PAGAMENTI (aggiunta dinamicamente dopo il report vendite)
// ============================================================
function renderPayments(data) {
  const valuta = settings.valuta || '€';
  // Cerca o crea il contenitore della sezione pagamenti
  let section = document.getElementById('payments-section');
  if (!section) {
    const main = document.querySelector('main');
    if (!main) return;
    section = document.createElement('div');
    section.id = 'payments-section';
    section.className = 'section';
    section.style.marginTop = '1.5rem';
    main.appendChild(section);
  }

  const m = data.summary.by_method;
  const methodCard = (label, icon, obj, color) => `
    <div style="background:${color.bg}; padding:1rem; border-radius:8px; border-left:4px solid ${color.border};">
      <div style="font-size:0.85rem; color:#666;">${icon} ${label}</div>
      <div style="font-size:1.3rem; font-weight:700; color:${color.border};">${formatPrice(obj.amount, valuta)}</div>
      <div style="font-size:0.8rem; color:#666;">${obj.count} pagamenti</div>
    </div>`;

  const shiftsRows = data.shifts.length === 0
    ? '<tr><td colspan="6" style="text-align:center; color:#666; padding:1rem;">Nessun turno registrato oggi.</td></tr>'
    : data.shifts.map(s => {
        const openT = s.opened_at ? s.opened_at.substring(11, 16) : '—';
        const closeT = s.closed_at ? s.closed_at.substring(11, 16) : '🟢 aperto';
        const diff = s.difference_cents;
        const diffHtml = diff == null ? '—' :
          diff === 0 ? '<span style="color:#2e7d32; font-weight:700;">0 €</span>' :
          diff > 0 ? `<span style="color:#1976d2; font-weight:700;">+${formatPrice(diff, valuta)}</span>` :
          `<span style="color:#c62828; font-weight:700;">${formatPrice(diff, valuta)}</span>`;
        return `<tr style="border-bottom:1px solid #eee;">
          <td style="padding:0.5rem;">${openT}–${closeT}</td>
          <td style="padding:0.5rem; text-align:right;">${formatPrice(s.opening_float_cents || 0, valuta)}</td>
          <td style="padding:0.5rem; text-align:right;">${s.declared_cash_cents != null ? formatPrice(s.declared_cash_cents, valuta) : '—'}</td>
          <td style="padding:0.5rem; text-align:right;">${s.expected_cash_cents != null ? formatPrice(s.expected_cash_cents, valuta) : '—'}</td>
          <td style="padding:0.5rem; text-align:right;">${diffHtml}</td>
          <td style="padding:0.5rem; text-align:center;">${s.status === 'aperto' ? '🟢' : '✅'}</td>
        </tr>`;
      }).join('');

  const cashierRows = data.by_cashier.length === 0 ? '' : `
    <h3 style="font-size:1rem; margin-top:1.5rem; margin-bottom:0.5rem;">Incassi per cassiere</h3>
    <div style="background:#fafafa; border-radius:6px; padding:0.5rem 1rem;">
      ${data.by_cashier.map(c => `<div style="display:flex; justify-content:space-between; padding:0.4rem 0; border-bottom:1px solid #eee;"><span>👤 ${escapeHtml(c.name)}</span><span><strong>${formatPrice(c.total_cents, valuta)}</strong> <span style="color:#666; font-size:0.85rem;">(${c.count} pag.)</span></span></div>`).join('')}
    </div>`;

  section.innerHTML = `
    <h2>💰 Pagamenti del giorno</h2>
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:0.8rem; margin-bottom:1rem;">
      <div style="background:#e8f5e9; padding:1rem; border-radius:8px; border-left:4px solid #2e7d32;">
        <div style="font-size:0.85rem; color:#666;">Totale incassato</div>
        <div style="font-size:1.6rem; font-weight:700; color:#2e7d32;">${formatPrice(data.summary.total_cents, valuta)}</div>
        <div style="font-size:0.8rem; color:#666;">${data.summary.count} pagamenti</div>
      </div>
      ${methodCard('Contanti', '💵', m.contanti, { bg: '#e8f5e9', border: '#2e7d32' })}
      ${methodCard('Carta', '💳', m.carta, { bg: '#e3f2fd', border: '#1976d2' })}
      ${methodCard('Satispay', '📱', m.satispay, { bg: '#ffebee', border: '#d32f2f' })}
    </div>

    <h3 style="font-size:1rem; margin-top:1rem; margin-bottom:0.5rem;">Turni di cassa</h3>
    <table style="width:100%; border-collapse:collapse; font-size:0.9rem; background:#fafafa; border-radius:6px; overflow:hidden;">
      <thead>
        <tr style="background:#eee; text-align:left;">
          <th style="padding:0.5rem;">Orario</th>
          <th style="padding:0.5rem; text-align:right;">Fondo</th>
          <th style="padding:0.5rem; text-align:right;">Dichiarato</th>
          <th style="padding:0.5rem; text-align:right;">Atteso</th>
          <th style="padding:0.5rem; text-align:right;">Differenza</th>
          <th style="padding:0.5rem; text-align:center;">Stato</th>
        </tr>
      </thead>
      <tbody>${shiftsRows}</tbody>
    </table>

    ${cashierRows}

    <button onclick="exportPaymentsCSV()" style="margin-top:1.5rem; background:#1976d2;">📥 Esporta pagamenti CSV</button>
  `;
}

function exportPaymentsCSV() {
  const date = document.getElementById('report-date').value;
  window.location.href = '/api/export/payments.csv' + (date ? '?date=' + date : '');
}

function exportOrdersCSV() {
  const date = document.getElementById('report-date').value;
  window.location.href = '/api/export/orders.csv' + (date ? '?date=' + date : '');
}
function exportReportCSV() {
  window.location.href = '/api/export/reports.csv';
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
initReportPage();
```

### FILE: public/js/settings.js
```
// Logica della pagina impostazioni.

const TOGGLE_KEYS = ['consegne_attive', 'asporto_attivo', 'al_tavolo_attivo'];

async function initSettingsPage() {
  const settings = await loadAndApplySettings();
  renderForm(settings);

  document.getElementById('settings-form').addEventListener('submit', handleSave);
}

function renderForm(settings) {
  for (const [key, value] of Object.entries(settings)) {
    const el = document.getElementById(key);
    if (!el) continue;
    if (TOGGLE_KEYS.includes(key)) el.checked = value === '1';
    else                            el.value = value || '';
  }
}

async function handleSave(e) {
  e.preventDefault();
  const form = e.target;
  const data = {};

  for (const el of form.elements) {
    if (!el.name) continue;
    data[el.name] = el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value;
  }

  try {
    await API.put('/api/settings', data);
    showMessage('✅ Impostazioni salvate!', 'success');
    applySettings(data); // applica subito i nuovi colori/nome senza ricaricare
  } catch (err) {
    showMessage('❌ ' + err.message, 'error');
  }
}

function showMessage(text, type) {
  const box = document.getElementById('message-box');
  box.innerHTML = `<div class="message ${type}">${text}</div>`;
  setTimeout(() => { box.innerHTML = ''; }, 4000);
}

initSettingsPage();```

### FILE: public/js/users.js
```
async function initUsers() {
  await loadAndApplySettings();
  await loadDrivers();
  await loadUsers();
  document.getElementById('user-form').addEventListener('submit', handleCreateUser);
  document.getElementById('u-role').addEventListener('change', (e) => {
    document.getElementById('driver-select-group').style.display = e.target.value === 'fattorino' ? 'block' : 'none';
  });
}

async function loadDrivers() {
  try {
    const drivers = await API.get('/api/drivers');
    const sel = document.getElementById('u-driver');
    sel.innerHTML = '<option value="">Scegli...</option>' + drivers.map(d => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('');
  } catch (err) { console.error(err); }
}

async function loadUsers() {
  try {
    const users = await API.get('/api/users');
    const container = document.getElementById('users-list');
    const roleLabels = { admin: 'Titolare', cassa: 'Cassa', cucina: 'Cucina', fattorino: 'Fattorino' };
    if (users.length === 0) { container.innerHTML = '<p style="color:#666;">Nessun utente trovato.</p>'; return; }
    container.innerHTML = users.map(u => `
      <div class="user-row">
        <div>
          <strong>${escapeHtml(u.name)}</strong> <span style="color:#666; font-size:0.85rem;">(@${escapeHtml(u.username)})</span><br>
          <span class="role-badge role-${u.role}">${roleLabels[u.role] || u.role}</span>
          ${u.driver_name ? `<span style="font-size:0.85rem; color:#666;"> → ${escapeHtml(u.driver_name)}</span>` : ''}
        </div>
        <div>
          <button onclick="deleteUser(${u.id}, '${escapeHtml(u.name)}')" style="background:#d32f2f; padding:0.4rem 0.8rem; font-size:0.85rem;">Elimina</button>
        </div>
      </div>
    `).join('');
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function handleCreateUser(e) {
  e.preventDefault();
  const payload = {
    name: document.getElementById('u-name').value.trim(),
    username: document.getElementById('u-username').value.trim(),
    password: document.getElementById('u-password').value,
    role: document.getElementById('u-role').value,
    driver_id: document.getElementById('u-driver').value || null
  };
  try {
    await API.post('/api/users', payload);
    showMessage('✅ Utente creato con successo!', 'success');
    document.getElementById('user-form').reset();
    document.getElementById('driver-select-group').style.display = 'none';
    await loadUsers();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function deleteUser(id, name) {
  if (!confirm(`Eliminare l'utente "${name}"?`)) return;
  try { await API._req('DELETE', `/api/users/${id}`); showMessage('🗑️ Utente eliminato.', 'success'); await loadUsers(); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 4000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
initUsers();
```

### FILE: public/js/warehouse.js
```
let settings = {};
let ingredients = [];

// Funzioni di conversione per l'interfaccia
function toDisplayUnit(value, unit) {
  if (unit === 'g' || unit === 'ml') {
    const converted = value / 1000;
    return converted.toFixed(2).replace('.', ',');
  }
  return value;
}

function toBaseUnit(value, unit) {
  const parsed = parseFloat(String(value).replace(',', '.'));
  if (isNaN(parsed)) return 0;
  if (unit === 'g' || unit === 'ml') {
    return Math.round(parsed * 1000);
  }
  return Math.round(parsed);
}

function getDisplayUnit(unit) {
  if (unit === 'g') return 'kg';
  if (unit === 'ml') return 'L';
  return 'pz';
}

async function initWarehouse() {
  settings = await loadAndApplySettings();
  await loadIngredients();
  document.getElementById('ingredient-form').addEventListener('submit', handleSave);
  document.getElementById('cancel-btn').addEventListener('click', resetForm);
}

async function loadIngredients() {
  try {
    ingredients = await API.get('/api/ingredients');
    renderIngredients();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function renderIngredients() {
  const container = document.getElementById('ingredients-list');
  if (ingredients.length === 0) {
    container.innerHTML = '<p style="color:#666; padding:1rem 0;">Nessun ingrediente in magazzino.</p>';
    return;
  }

  container.innerHTML = ingredients.map(i => {
    const costEuro = (i.cost_per_unit_cents / 100).toFixed(2).replace('.', ',');
    const unitLabel = { g: 'al kg', ml: 'al litro', pz: 'a pezzo' }[i.unit] || i.unit;
    
    const isLow = i.stock_quantity <= i.low_stock_threshold;
    
    // Convertiamo i grammi/ml in kg/L per la visualizzazione
    const displayStock = toDisplayUnit(i.stock_quantity, i.unit);
    const displayThreshold = toDisplayUnit(i.low_stock_threshold, i.unit);
    const displayUnit = getDisplayUnit(i.unit);
    
    return `
      <div class="table-row">
        <span><strong>${escapeHtml(i.name)}</strong></span>
        <span>${costEuro} € <small style="color:#666">${unitLabel}</small></span>
        <span>${displayUnit}</span>
        <span class="${isLow ? 'low-stock' : ''}">
          ${displayStock} ${displayUnit}
          ${isLow ? `<br><small style="font-size:0.7rem;">⚠️ Sotto scorta (min: ${displayThreshold} ${displayUnit})</small>` : ''}
        </span>
        <span style="display:flex; gap:0.3rem;">
          <button onclick="addStock(${i.id}, '${escapeHtml(i.name)}', '${i.unit}')" style="background:#2e7d32; padding:0.3rem 0.6rem; font-size:0.8rem;">Carica</button>
          <button onclick="editIngredient(${i.id})" style="background:#1976d2; padding:0.3rem 0.6rem; font-size:0.8rem;">Mod</button>
          <button onclick="deleteIngredient(${i.id})" style="background:#d32f2f; padding:0.3rem 0.6rem; font-size:0.8rem;">Elimina</button>
        </span>
      </div>
    `;
  }).join('');
}

async function handleSave(e) {
  e.preventDefault();
  const id = document.getElementById('ing-id').value;
  const name = document.getElementById('ing-name').value.trim();
  const unit = document.getElementById('ing-unit').value;
  const costEuro = parseFloat(document.getElementById('ing-cost').value.replace(',', '.'));
  
  // Prendiamo i valori inseriti (in kg/L) e li convertiamo in grammi/ml
  const stockInput = document.getElementById('ing-stock').value;
  const thresholdInput = document.getElementById('ing-threshold').value;
  
  const baseStock = toBaseUnit(stockInput, unit);
  const baseThreshold = toBaseUnit(thresholdInput, unit);

  if (isNaN(costEuro) || costEuro < 0) return showMessage('❌ Costo non valido.', 'error');

  const payload = { 
    name, 
    unit, 
    cost_per_unit_cents: Math.round(costEuro * 100), 
    stock_quantity: baseStock, 
    low_stock_threshold: baseThreshold 
  };

  try {
    if (id) { await API.put(`/api/ingredients/${id}`, payload); showMessage('✅ Modificato.', 'success'); }
    else { await API.post('/api/ingredients', payload); showMessage('✅ Aggiunto.', 'success'); }
    resetForm(); await loadIngredients();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function editIngredient(id) {
  const ing = ingredients.find(i => i.id === id);
  if (!ing) return;
  
  document.getElementById('ing-id').value = ing.id; 
  document.getElementById('ing-name').value = ing.name; 
  document.getElementById('ing-unit').value = ing.unit; 
  document.getElementById('ing-cost').value = (ing.cost_per_unit_cents / 100).toFixed(2).replace('.', ',');
  
  // Convertiamo i grammi in kg per mostrarli nel form
  document.getElementById('ing-stock').value = toDisplayUnit(ing.stock_quantity, ing.unit); 
  document.getElementById('ing-threshold').value = toDisplayUnit(ing.low_stock_threshold, ing.unit); 
  
  document.getElementById('form-title').textContent = '✏️ Modifica ingrediente'; 
  document.getElementById('submit-btn').textContent = 'Salva modifiche'; 
  document.getElementById('cancel-btn').style.display = 'inline-block';
}

function resetForm() {
  document.getElementById('ingredient-form').reset(); 
  document.getElementById('ing-id').value = ''; 
  document.getElementById('form-title').textContent = '➕ Aggiungi un ingrediente'; 
  document.getElementById('submit-btn').textContent = 'Aggiungi ingrediente'; 
  document.getElementById('cancel-btn').style.display = 'none';
}

async function addStock(id, name, unit) {
  const displayUnit = getDisplayUnit(unit);
  const input = prompt(`Quanto ${name} vuoi caricare? (in ${displayUnit})`);
  if (!input) return;
  
  // Convertiamo il valore inserito dall'utente (kg/L) in grammi/ml
  const baseQty = toBaseUnit(input, unit);
  if (baseQty <= 0) return alert('Inserisci una quantità valida.');
  
  try {
    await API.post(`/api/ingredients/${id}/stock`, { quantity: baseQty });
    showMessage(`✅ Caricati ${input} ${displayUnit} di ${name}.`, 'success');
    await loadIngredients();
  } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

async function deleteIngredient(id) {
  if (!confirm('Eliminare questo ingrediente?')) return;
  try { await API._req('DELETE', `/api/ingredients/${id}`); await loadIngredients(); showMessage('🗑️ Eliminato.', 'success'); } catch (err) { showMessage('❌ ' + err.message, 'error'); }
}

function showMessage(text, type) { const box = document.getElementById('message-box'); box.innerHTML = `<div class="message ${type}">${text}</div>`; setTimeout(() => { box.innerHTML = ''; }, 4000); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

initWarehouse();```

### FILE: public/kitchen.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>🍳 Cucina</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .kitchen-layout { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; align-items: start; }
    @media (max-width: 900px) { .kitchen-layout { grid-template-columns: 1fr; } }
    .order-card {
      background: white; border-radius: var(--raggio); padding: 1rem; margin-bottom: 1rem;
      box-shadow: var(--ombra); border-left: 6px solid var(--colore-principale);
    }
    .order-card.preparing { border-left-color: #ff9800; }
    .order-card.ready { border-left-color: #2e7d32; }
    .order-header { display: flex; justify-content: space-between; font-weight: 700; font-size: 1.1rem; margin-bottom: 0.4rem; }
    .order-meta { font-size: 0.85rem; color: #666; margin-bottom: 0.8rem; }
    .item-row { display: flex; justify-content: space-between; padding: 0.25rem 0; font-size: 0.95rem; border-bottom: 1px dashed #eee; }
    .item-qty { font-weight: 700; color: var(--colore-principale); margin-right: 0.4rem; }
    .actions { margin-top: 1rem; display: flex; gap: 0.5rem; }
    .actions button { flex: 1; padding: 0.6rem; font-size: 0.9rem; }
    .actions .print-btn { flex: 0.3; background: #455a64; padding: 0.6rem; }
    .empty-col { color: #666; text-align: center; padding: 2rem; font-style: italic; background: rgba(0,0,0,0.02); border-radius: var(--raggio); }
    .header-btn { background: rgba(255,255,255,0.2); border: 1px solid white; color: white; padding: 0.3rem 0.7rem; border-radius: 4px; cursor: pointer; font-size: 0.8rem; margin-left: 0.6rem; }
    .header-btn:hover { background: rgba(255,255,255,0.35); }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>🍳 Cucina
      <button id="audio-toggle" class="header-btn" onclick="toggleAudio()">🔔 Audio ON</button>
      <button id="print-all-btn" class="header-btn" onclick="printAllNew()">🖨️ Stampa nuovi</button>
    </h1>
    <p class="subtitle">Gestisci gli ordini in preparazione</p>
  </header>
  <main>
    <div id="message-box"></div>
    <div class="kitchen-layout">
      <div>
        <h2 style="color: var(--colore-principale); font-size: 1.1rem; margin-bottom: 1rem;">📋 Da preparare</h2>
        <div id="col-new"></div>
      </div>
      <div>
        <h2 style="color: #ff9800; font-size: 1.1rem; margin-bottom: 1rem;">🔥 In preparazione</h2>
        <div id="col-preparing"></div>
      </div>
    </div>
    <div style="margin-top: 2rem;">
      <h2 style="color: #2e7d32; font-size: 1.1rem; margin-bottom: 1rem;">✅ Pronti (in attesa di consegna/ritiro)</h2>
      <div id="col-ready" class="kitchen-layout"></div>
    </div>
  </main>
  <script src="/js/common.js"></script>
  <script src="/js/kitchen.js"></script>
</body>
</html>
```

### FILE: public/login.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Login - Gestionale Pizzeria</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .login-container { max-width: 400px; margin: 10vh auto; background: white; padding: 2rem; border-radius: var(--raggio); box-shadow: var(--ombra); }
    .login-container h1 { text-align: center; color: var(--colore-principale); margin-bottom: 0.5rem; }
    .login-container p { text-align: center; color: #666; margin-bottom: 2rem; }
  </style>
</head>
<body>
  <div class="login-container">
    <h1>🍕 Gestionale Pizzeria</h1>
    <p>Accedi per continuare</p>
    
    <div id="message-box"></div>

    <form id="login-form">
      <div class="form-group">
        <label for="username">Nome utente</label>
        <input type="text" id="username" required style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;">
      </div>
      <div class="form-group">
        <label for="password">Password</label>
        <input type="password" id="password" required style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;">
      </div>
      <button type="submit" style="width:100%; margin-top:1rem; padding:0.8rem; font-size:1rem;">Accedi</button>
    </form>
  </div>

  <script>
    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('username').value;
      const password = document.getElementById('password').value;
      const box = document.getElementById('message-box');
      box.innerHTML = '';

      try {
        const res = await fetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        
        const data = await res.json();
        if (res.ok) {
          window.location.href = '/'; // Login riuscito, vai alla Home
        } else {
          box.innerHTML = `<div class="message error">❌ ${data.error}</div>`;
        }
      } catch (err) {
        box.innerHTML = `<div class="message error">❌ Errore di connessione.</div>`;
      }
    });
  </script>
</body>
</html>```

### FILE: public/menu.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Menù</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .cat-row { display: flex; justify-content: space-between; align-items: center; padding: 0.4rem 0.6rem; border: 1px solid #eee; border-radius: 4px; background: white; }
    .cat-row span { font-weight: 500; }
    .move-btn { background: #f0f0f0; border: 1px solid #ccc; padding: 0.2rem 0.5rem; border-radius: 4px; cursor: pointer; font-size: 0.9rem; color: #333; }
    .move-btn:hover { background: #e0e0e0; }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>🍕 Menù</h1>
    <p class="subtitle">Gestisci piatti, prezzi e categorie</p>
  </header>

  <main>
    <div id="message-box"></div>

    <div class="section">
      <h2 id="form-title">➕ Aggiungi un piatto</h2>
      <form id="item-form">
        <input type="hidden" id="item-id">
        <div class="form-group">
          <label for="name">Nome *</label>
          <input type="text" id="name" required placeholder="es. Margherita">
        </div>
        <div class="form-group">
          <label for="description">Descrizione</label>
          <input type="text" id="description" placeholder="es. Pomodoro, mozzarella, basilico">
        </div>
        <div class="form-group">
          <label for="price">Prezzo (€) *</label>
          <input type="text" id="price" required inputmode="decimal" placeholder="es. 6,50">
        </div>
        <div class="form-group">
          <label for="category">Categoria *</label>
          <div style="display:flex; gap:0.5rem;">
            <select id="category" required style="flex:1; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;"></select>
            <button type="button" onclick="openCategoryModal()" style="background:#9c27b0; padding:0 1rem;">Gestisci</button>
          </div>
        </div>
        <button type="submit" id="submit-btn">Aggiungi piatto</button>
        <button type="button" id="cancel-btn" style="display:none; background:#999;">Annulla</button>
      </form>
    </div>

    <div id="menu-list"><p style="text-align:center;">Caricamento...</p></div>
  </main>

  <!-- Modale Ricetta -->
  <div id="recipe-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.5); z-index:1000; align-items:center; justify-content:center;">
    <div style="background:white; padding:1.5rem; border-radius:var(--raggio); width:90%; max-width:600px; max-height:90vh; overflow-y:auto;">
      <h2 id="recipe-title" style="color:var(--colore-principale); margin-top:0;">Ricetta</h2>
      <div id="recipe-body"></div>
      <button type="button" onclick="closeRecipe()" style="width:100%; margin-top:1rem; background:#999;">Chiudi</button>
    </div>
  </div>

  <!-- Modale Categorie -->
  <div id="category-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.5); z-index:1000; align-items:center; justify-content:center;">
    <div style="background:white; padding:1.5rem; border-radius:var(--raggio); width:90%; max-width:400px; max-height:90vh; overflow-y:auto;">
      <h2 style="color:var(--colore-principale); margin-top:0;">Gestisci Categorie</h2>
      
      <div style="display:flex; gap:0.5rem; margin-bottom:1rem;">
        <input type="text" id="new-cat-name" placeholder="Nuova categoria" style="flex:1; padding:0.5rem; border:1px solid #ccc; border-radius:4px;">
        <button type="button" onclick="saveCategory()" style="background:#2e7d32; padding:0 1rem;">Salva</button>
      </div>

      <div id="categories-list" style="display:flex; flex-direction:column; gap:0.4rem;"></div>
      
      <button type="button" onclick="closeCategoryModal()" style="width:100%; margin-top:1.5rem; background:#999;">Chiudi</button>
    </div>
  </div>

  <script src="/js/common.js"></script>
  <script src="/js/menu.js"></script>
</body>
</html>```

### FILE: public/new-order.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Nuovo ordine</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .order-layout { display: grid; grid-template-columns: 1fr 360px; gap: 1rem; align-items: start; }
    @media (max-width: 900px) { .order-layout { grid-template-columns: 1fr; } }
    .category-filters { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .cat-btn { background: white; border: 1px solid var(--colore-bordo); color: var(--colore-testo); padding: 0.5rem 1rem; border-radius: 20px; cursor: pointer; font-size: 0.9rem; transition: all 0.15s; }
    .cat-btn:hover { border-color: var(--colore-principale); }
    .cat-btn.active { background: var(--colore-principale); color: white; border-color: var(--colore-principale); font-weight: 600; }
    .menu-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 0.6rem; }
    .menu-tile { background: white; border-radius: var(--raggio); padding: 0.8rem; border: 2px solid var(--colore-bordo); cursor: pointer; text-align: left; font-family: inherit; color: var(--colore-testo); transition: all 0.12s; position: relative; }
    .menu-tile:hover { border-color: var(--colore-principale); transform: translateY(-1px); }
    .menu-tile .nome { font-weight: 600; display: block; margin-bottom: 0.2rem; font-size: 0.92rem; }
    .menu-tile .prezzo { color: var(--colore-principale); font-weight: 700; font-size: 0.95rem; }
    .cart-row { display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 0; border-bottom: 1px solid var(--colore-bordo); gap: 0.5rem; }
    .qty-btn { width: 30px; height: 30px; padding: 0; border-radius: 50%; font-size: 1rem; line-height: 1; }
    .cart-total { display: flex; justify-content: space-between; font-size: 1.2rem; font-weight: 700; margin-top: 1rem; padding-top: 0.7rem; border-top: 2px solid var(--colore-principale); color: var(--colore-principale); }
    .type-picker { display: flex; gap: 0.4rem; flex-wrap: wrap; }
    .type-picker label { flex: 1; min-width: 90px; text-align: center; cursor: pointer; padding: 0.6rem; border: 2px solid var(--colore-bordo); border-radius: var(--raggio); font-weight: 500; user-select: none; }
    .type-picker input { display: none; }
    .type-picker label:has(input:checked) { border-color: var(--colore-principale); background: rgba(0,0,0,0.03); color: var(--colore-principale); font-weight: 700; }
    details.new-customer-box { background: #fafafa; border: 1px solid var(--colore-bordo); border-radius: var(--raggio); padding: 0.8rem; margin-top: 1rem; }
    details.new-customer-box summary { cursor: pointer; color: var(--colore-principale); font-weight: 700; font-size: 1rem; }
    .slot-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(82px, 1fr)); gap: 0.4rem; }
    .slot-btn { padding: 0.5rem 0.3rem; border: 2px solid transparent; border-radius: 6px; cursor: pointer; text-align: center; font-family: inherit; transition: all 0.15s; }
    .slot-btn.green { background: #e8f5e9; color: #2e7d32; border-color: #a5d6a7; }
    .slot-btn.yellow { background: #fff3e0; color: #e65100; border-color: #ffcc80; }
    .slot-btn.red { background: #ffebee; color: #c62828; border-color: #ef9a9a; }
    .slot-btn.past { opacity: 0.3; cursor: not-allowed; text-decoration: line-through; }
    .slot-btn.selected { border-color: var(--colore-principale); border-width: 3px; box-shadow: 0 0 0 2px white inset; font-weight: 700; }
    .slot-btn:hover:not(.past) { transform: translateY(-1px); box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
    .slot-btn .time { font-weight: 700; font-size: 0.95rem; display: block; }
    .slot-btn .count { font-size: 0.72rem; margin-top: 1px; }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>📝 Nuovo ordine</h1>
    <p class="subtitle">Componi l'ordine con un tap sui piatti</p>
  </header>
  <main>
    <div id="message-box"></div>
    <div class="order-layout">
      <div>
        <div class="section">
          <h2>1. Tipo di ordine</h2>
          <div class="type-picker" id="type-picker"></div>
        </div>
        <div class="section">
          <h2>2. Orario *</h2>
          <div id="slot-info" style="margin-bottom:0.5rem; font-size:0.9rem; color:#666;"></div>
          <div class="slot-grid" id="slot-grid"><p style="color:#666;">Caricamento...</p></div>
        </div>
        <div class="section" id="customer-section">
          <h2>3. Cliente</h2>
          <select id="customer-select" style="display:none;"><option value="">—</option></select>
          <div id="selected-badge" style="display:none; background:#e8f5e9; padding:0.8rem; border-radius:8px; color:#2e7d32; font-weight:500;"></div>
          <div id="customer-picker">
            <div class="form-group">
              <label for="customer-search">🔍 Cerca cliente</label>
              <input type="text" id="customer-search" placeholder="Scrivi nome o telefono..." style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;">
            </div>
            <div id="customer-results"></div>
            <details class="new-customer-box" open>
              <summary>➕ Aggiungi nuovo cliente (o usa se già esiste)</summary>
              <div style="margin-top:0.8rem;">
                <div class="form-group"><label for="nc-phone">Telefono</label><input type="tel" id="nc-phone" placeholder="3331234567" style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;"></div>
                <div class="form-group"><label for="nc-name">Nome *</label><input type="text" id="nc-name" style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;"></div>
                <div class="form-group" id="nc-address-group"><label for="nc-address">Indirizzo (solo consegne)</label><input type="text" id="nc-address" style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;"></div>
                <div id="nc-live-results"></div>
                <button type="button" id="nc-save-btn" onclick="saveOrSelectCustomer()" style="padding:0.6rem 1rem; font-size:0.95rem; width:100%; margin-top:0.5rem;">➕ Salva e usa per questo ordine</button>
              </div>
            </details>
          </div>
        </div>
        <div class="section" id="address-section" style="display:none;">
          <h2>4. Indirizzo di consegna</h2>
          <div class="form-group"><input type="text" id="delivery-address" placeholder="es. Via Roma 10" style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;"></div>
        </div>
        <div class="section">
          <h2>5. Piatti</h2>
          <div class="category-filters" id="category-filters"></div>
          <div class="menu-grid" id="menu-grid"></div>
        </div>
      </div>
      <div class="section" style="position:sticky; top:1rem;">
        <h2>🧾 Riepilogo</h2>
        <div id="cart-empty" style="color:#666; text-align:center; padding:1rem 0;">Nessun piatto selezionato</div>
        <div id="cart-items"></div>
        <div class="cart-total" id="cart-total" style="display:none;"><span>Totale</span><span id="cart-total-value">0,00 €</span></div>
        <div class="form-group" style="margin-top:1rem;"><label for="order-notes">Note per l'ordine</label><input type="text" id="order-notes" placeholder="es. Citofono rotto" style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;"></div>
        <button type="button" id="create-order-btn" style="width:100%; margin-top:0.5rem; font-size:1.05rem; padding:0.9rem;">✅ Crea ordine</button>
      </div>
    </div>
  </main>
  <div id="customize-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.5); z-index:1000; align-items:center; justify-content:center;">
    <div style="background:white; padding:1.5rem; border-radius:var(--raggio); width:90%; max-width:500px; max-height:90vh; overflow-y:auto;">
      <h2 id="customize-title" style="color:var(--colore-principale); margin-top:0;">Personalizza</h2>
      <p style="font-size:0.9rem; color:#666; margin-bottom:1rem;">Gli extra costano 1,00 €.</p>
      <div id="customize-ingredients" style="display:flex; flex-direction:column; gap:0.6rem;"></div>
      <div style="display:flex; gap:0.5rem; margin-top:1.5rem;">
        <button type="button" onclick="closeCustomize()" style="background:#999; flex:1;">Annulla</button>
        <button type="button" onclick="saveCustomization()" style="flex:2;">Applica</button>
      </div>
    </div>
  </div>
  <script src="/js/common.js"></script>
  <script src="/js/new-order.js"></script>
</body>
</html>
```

### FILE: public/orders.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Ordini</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .filter-bar { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.2rem; background: white; padding: 1rem; border-radius: var(--raggio); box-shadow: var(--ombra); align-items: center; }
    .filter-bar select, .filter-bar input { padding: 0.5rem; border: 1px solid var(--colore-bordo); border-radius: var(--raggio); font-size: 0.95rem; font-family: inherit; }
    .order-item { background: white; border-radius: var(--raggio); padding: 1.2rem; box-shadow: var(--ombra); margin-bottom: 1rem; border-left: 4px solid var(--colore-bordo); }
    .order-item.nuovo { border-left-color: var(--colore-principale); }
    .order-item.in_preparazione { border-left-color: #ff9800; }
    .order-item.pronto { border-left-color: #2e7d32; }
    .order-item.in_consegna { border-left-color: #1976d2; }
    .order-item.completato { border-left-color: #9e9e9e; opacity: 0.8; }
    .order-item.annullato { border-left-color: #d32f2f; opacity: 0.6; }
    .order-header { display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.8rem; }
    .order-title { font-size: 1.1rem; font-weight: 700; margin: 0; }
    .order-time { font-size: 0.85rem; color: #666; }
    .badge { display: inline-block; padding: 0.2rem 0.6rem; border-radius: 12px; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; }
    .badge.nuovo { background: #ffebee; color: #d32f2f; }
    .badge.in_preparazione { background: #fff3e0; color: #e65100; }
    .badge.pronto { background: #e8f5e9; color: #2e7d32; }
    .badge.in_consegna { background: #e3f2fd; color: #1565c0; }
    .badge.completato { background: #f5f5f5; color: #616161; }
    .badge.annullato { background: #ffebee; color: #b71c1c; }
    .order-body { display: grid; grid-template-columns: 1fr 250px; gap: 1rem; align-items: start; }
    @media (max-width: 700px) { .order-body { grid-template-columns: 1fr; } }
    .items-list { font-size: 0.9rem; color: #444; }
    .item-line { display: flex; justify-content: space-between; padding: 0.2rem 0; border-bottom: 1px dashed #eee; }
    .order-sidebar { background: #fafafa; padding: 0.8rem; border-radius: var(--raggio); border: 1px solid #eee; }
    .order-total { font-size: 1.2rem; font-weight: 700; color: var(--colore-principale); margin-bottom: 0.8rem; }
    .driver-select { width: 100%; padding: 0.6rem; border: 1px solid var(--colore-bordo); border-radius: var(--raggio); font-size: 0.9rem; background: white; }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>📋 Ordini</h1>
    <p class="subtitle">Storico e gestione consegne</p>
  </header>
  <main>
    <div id="message-box"></div>
    <div class="filter-bar">
      <label for="filter-status" style="font-weight:600;">Filtra:</label>
      <select id="filter-status">
        <option value="">Tutti</option>
        <option value="nuovo">Nuovo</option>
        <option value="in_preparazione">In preparazione</option>
        <option value="pronto">Pronto</option>
        <option value="in_consegna">In consegna</option>
        <option value="completato">Completato</option>
        <option value="annullato">Annullato</option>
      </select>
      <button type="button" onclick="loadOrders()" style="padding: 0.5rem 1rem; font-size: 0.9rem;">🔄 Aggiorna</button>
      <button type="button" onclick="exportOrdersCSV()" style="background:#2e7d32; padding:0.5rem 1rem; font-size:0.9rem; margin-left:auto;">📥 Esporta CSV</button>
    </div>
    <div id="orders-list"><p style="text-align:center; color:#666;">Caricamento...</p></div>
  </main>
  <script src="/js/common.js"></script>
  <script src="/js/orders.js"></script>
</body>
</html>
```

### FILE: public/report.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Report Vendite</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .stat-card { background: white; padding: 1.5rem; border-radius: var(--raggio); box-shadow: var(--ombra); text-align: center; }
    .stat-value { font-size: 2rem; font-weight: 700; margin: 0.5rem 0; }
    .stat-label { color: #666; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 1px; font-weight: 600; }
    .stat-card.revenue .stat-value { color: #1976d2; }
    .stat-card.cost .stat-value { color: #d32f2f; }
    .stat-card.margin .stat-value { color: #2e7d32; }
    .stat-card.orders .stat-value { color: var(--colore-principale); }
    .report-section { background: white; border-radius: var(--raggio); padding: 1.5rem; box-shadow: var(--ombra); margin-bottom: 1.5rem; }
    .report-section h2 { margin-top: 0; color: var(--colore-principale); font-size: 1.1rem; border-bottom: 1px solid var(--colore-bordo); padding-bottom: 0.5rem; }
    .list-row { display: flex; justify-content: space-between; padding: 0.6rem 0; border-bottom: 1px dashed #eee; font-size: 0.95rem; }
    .list-row:last-child { border-bottom: none; }
    .type-badge { display: inline-block; padding: 0.2rem 0.6rem; border-radius: 12px; font-size: 0.75rem; font-weight: 600; background: #f0f0f0; color: #333; }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>📊 Report Vendite</h1>
    <p class="subtitle">Incassi, costi del cibo e margini</p>
  </header>
  <main>
    <div class="filter-bar" style="display:flex; gap:1rem; align-items:center; margin-bottom:1.5rem; background:white; padding:1rem; border-radius:var(--raggio); box-shadow:var(--ombra); flex-wrap:wrap;">
      <label for="report-date" style="font-weight:600;">Data:</label>
      <input type="date" id="report-date" style="padding:0.5rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;">
      <button type="button" onclick="exportOrdersCSV()" style="background:#1976d2; padding:0.5rem 1rem; font-size:0.9rem; margin-left:auto;">📥 Ordini del Giorno (CSV)</button>
      <button type="button" onclick="exportReportCSV()" style="background:#2e7d32; padding:0.5rem 1rem; font-size:0.9rem;">📥 Vendite 31gg (CSV)</button>
    </div>
    <div class="stats-grid" id="stats-grid">
      <div class="stat-card revenue"><div class="stat-label">Incasso Totale</div><div class="stat-value" id="stat-revenue">...</div></div>
      <div class="stat-card cost"><div class="stat-label">Costo del Cibo</div><div class="stat-value" id="stat-cost">...</div></div>
      <div class="stat-card margin"><div class="stat-label">Margine Lordo</div><div class="stat-value" id="stat-margin">...</div><div id="stat-margin-percent" style="font-size:0.9rem; font-weight:600; color:#2e7d32;"></div></div>
      <div class="stat-card orders"><div class="stat-label">Numero Ordini</div><div class="stat-value" id="stat-orders">...</div></div>
    </div>
    <div class="report-section"><h2>🏆 Piatti più venduti</h2><div id="top-items-list"><p style="color:#666;">Caricamento...</p></div></div>
    <div class="report-section"><h2>🛵 Dettaglio per tipo di servizio</h2><div id="by-type-list"><p style="color:#666;">Caricamento...</p></div></div>
  </main>
  <script src="/js/common.js"></script>
  <script src="/js/report.js"></script>
</body>
</html>
```

### FILE: public/settings.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Impostazioni</title>
  <link rel="stylesheet" href="/css/style.css">
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>⚙️ Impostazioni</h1>
    <p class="subtitle">Personalizza il gestionale</p>
  </header>
  <main>
    <div id="message-box"></div>
    <form id="settings-form">
      <div class="section">
        <h2>Identità della pizzeria</h2>
        <div class="form-group"><label for="nome_pizzeria">Nome pizzeria</label><input type="text" id="nome_pizzeria" name="nome_pizzeria"></div>
        <div class="form-group"><label for="telefono_pizzeria">Telefono</label><input type="text" id="telefono_pizzeria" name="telefono_pizzeria"></div>
        <div class="form-group"><label for="indirizzo_pizzeria">Indirizzo</label><input type="text" id="indirizzo_pizzeria" name="indirizzo_pizzeria"></div>
        <div class="form-group"><label for="messaggio_pie_pagina">Messaggio piè di pagina</label><input type="text" id="messaggio_pie_pagina" name="messaggio_pie_pagina"></div>
      </div>
      <div class="section">
        <h2>Colori</h2>
        <div class="form-group"><label for="colore_principale">Colore principale</label><input type="color" id="colore_principale" name="colore_principale"></div>
        <div class="form-group"><label for="colore_secondario">Colore secondario</label><input type="color" id="colore_secondario" name="colore_secondario"></div>
        <div class="form-group"><label for="colore_testo">Colore del testo</label><input type="color" id="colore_testo" name="colore_testo"></div>
      </div>
      <div class="section">
        <h2>⏰ Orari e Slot di consegna</h2>
        <p style="color:#666; font-size:0.9rem; margin-top:0;">Configura come suddividere l'orario di lavoro in fasce e quanta capacità assegnare a ciascuna.</p>
        <div class="form-group"><label for="slot_capacity">Capienza massima per slot (pizze)</label><input type="number" id="slot_capacity" name="slot_capacity" min="1" value="10"></div>
        <div class="form-group"><label for="slot_interval_minutes">Intervallo tra slot (minuti)</label><input type="number" id="slot_interval_minutes" name="slot_interval_minutes" min="5" step="5" value="15"></div>
        <div class="form-group"><label for="opening_time">Ora di apertura</label><input type="time" id="opening_time" name="opening_time" value="18:00"></div>
        <div class="form-group"><label for="closing_time">Ora di chiusura</label><input type="time" id="closing_time" name="closing_time" value="23:30"></div>
      </div>
      <div class="section">
        <h2>Servizi attivi</h2>
        <div class="form-group toggle-row"><input type="checkbox" id="consegne_attive" name="consegne_attive"><label for="consegne_attive">Consegne a domicilio</label></div>
        <div class="form-group toggle-row"><input type="checkbox" id="asporto_attivo" name="asporto_attivo"><label for="asporto_attivo">Asporto</label></div>
        <div class="form-group toggle-row"><input type="checkbox" id="al_tavolo_attivo" name="al_tavolo_attivo"><label for="al_tavolo_attivo">Servizio al tavolo</label></div>
      </div>
      <button type="submit">💾 Salva impostazioni</button>
    </form>
  </main>
  <script src="/js/common.js"></script>
  <script src="/js/settings.js"></script>
</body>
</html>
```

### FILE: public/users.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Utenti</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .user-row { display: flex; justify-content: space-between; align-items: center; padding: 0.8rem; border-bottom: 1px solid var(--colore-bordo); }
    .role-badge { padding: 0.2rem 0.6rem; border-radius: 12px; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; }
    .role-admin { background: #e3f2fd; color: #1565c0; }
    .role-cassa { background: #e8f5e9; color: #2e7d32; }
    .role-cucina { background: #fff3e0; color: #e65100; }
    .role-fattorino { background: #f3e5f5; color: #7b1fa2; }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>🔐 Gestione Utenti</h1>
    <p class="subtitle">Crea account per i tuoi dipendenti</p>
  </header>
  <main>
    <div id="message-box"></div>
    <div class="section">
      <h2>➕ Aggiungi un utente</h2>
      <form id="user-form">
        <div class="form-group"><label>Nome</label><input type="text" id="u-name" required style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;"></div>
        <div class="form-group"><label>Nome utente (per il login)</label><input type="text" id="u-username" required style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;"></div>
        <div class="form-group"><label>Password</label><input type="password" id="u-password" required style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;"></div>
        <div class="form-group">
          <label>Ruolo</label>
          <select id="u-role" required style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;">
            <option value="cassa">Cassa</option>
            <option value="cucina">Cucina</option>
            <option value="fattorino">Fattorino</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div class="form-group" id="driver-select-group" style="display:none;">
          <label>Collega al Fattorino</label>
          <select id="u-driver" style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;">
            <option value="">Scegli...</option>
          </select>
        </div>
        <button type="submit">Crea Utente</button>
      </form>
    </div>
    <div class="section">
      <h2>Utenti Attivi</h2>
      <div id="users-list"><p style="color:#666;">Caricamento...</p></div>
    </div>
  </main>
  <script src="/js/common.js"></script>
  <script src="/js/users.js"></script>
</body>
</html>
```

### FILE: public/warehouse.html
```
<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Magazzino</title>
  <link rel="stylesheet" href="/css/style.css">
  <style>
    .table-row { display: grid; grid-template-columns: 2fr 1fr 1fr 1fr auto; gap: 0.5rem; align-items: center; padding: 0.6rem 0; border-bottom: 1px solid var(--colore-bordo); }
    @media (max-width: 900px) { .table-row { grid-template-columns: 1fr; gap: 0.2rem; padding: 1rem 0; } }
    .table-header { font-weight: 700; color: var(--colore-principale); border-bottom: 2px solid var(--colore-principale); margin-bottom: 0.5rem; }
    .low-stock { color: #d32f2f; font-weight: 700; }
  </style>
</head>
<body>
  <header>
    <nav class="back-bar"><a href="/">← Home</a></nav>
    <h1>📦 Magazzino</h1>
    <p class="subtitle">Gestisci ingredienti, costi e scorte</p>
  </header>

  <main>
    <div id="message-box"></div>

    <div class="section">
      <h2 id="form-title">➕ Aggiungi un ingrediente</h2>
      <form id="ingredient-form">
        <input type="hidden" id="ing-id">
        <div class="form-group">
          <label for="ing-name">Nome *</label>
          <input type="text" id="ing-name" required placeholder="es. Mozzarella">
        </div>
        <div class="form-group">
          <label for="ing-unit">Unità di misura *</label>
          <select id="ing-unit" style="width:100%; padding:0.55rem; border:1px solid var(--colore-bordo); border-radius:var(--raggio); font-size:1rem;">
            <option value="g">Grammi (g) - es. farina, mozzarella</option>
            <option value="ml">Millilitri (ml) - es. olio, salsa</option>
            <option value="pz">Pezzi (pz) - es. uova, lattine</option>
          </select>
        </div>
        <div class="form-group">
          <label for="ing-cost">Costo per 1 kg / 1 Litro / 1 pezzo (€) *</label>
          <input type="text" id="ing-cost" required inputmode="decimal" placeholder="es. 5,50">
        </div>
        <div class="form-group">
          <label for="ing-stock">Scorta attuale (in kg, litri o pezzi)</label>
          <input type="text" id="ing-stock" inputmode="decimal" placeholder="es. 5 (per 5 kg)">
        </div>
        <div class="form-group">
          <label for="ing-threshold">Soglia di allarme scorte (in kg, litri o pezzi)</label>
          <input type="text" id="ing-threshold" inputmode="decimal" placeholder="es. 1 (per 1 kg)">
        </div>
        <button type="submit" id="submit-btn">Aggiungi ingrediente</button>
        <button type="button" id="cancel-btn" style="display:none; background:#999;">Annulla modifica</button>
      </form>
    </div>

    <div class="section">
      <h2>Lista Ingredienti</h2>
      <div class="table-header table-row">
        <span>Nome</span><span>Costo / unità</span><span>Unità</span><span>Scorta</span><span>Azioni</span>
      </div>
      <div id="ingredients-list"><p style="color:#666;">Caricamento...</p></div>
    </div>
  </main>

  <script src="/js/common.js"></script>
  <script src="/js/warehouse.js"></script>
</body>
</html>```

### FILE: schema.sql
```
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
  id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'g', cost_per_unit_cents INTEGER NOT NULL CHECK (cost_per_unit_cents >= 0), stock_quantity INTEGER NOT NULL DEFAULT 0, low_stock_threshold INTEGER NOT NULL DEFAULT 1000, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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
);```

### FILE: seed-demo.js
```
// seed-demo.js
// Inserisce 2 clienti e 2 fattorini di prova, solo se le tabelle sono vuote.
const db = require('./db');

const clienti = [
  { name: 'Luca Bianchi', phone: '3331112233', address: 'Via Roma 10, Milano' },
  { name: 'Anna Verdi',   phone: '3334445566', address: 'Corso Italia 25, Milano' },
];

const fattorini = [
  { name: 'Marco Rossi',  phone: '3401112233' },
  { name: 'Giulia Neri',  phone: '3404445566' },
];

const cCount = db.prepare('SELECT COUNT(*) AS c FROM customers').get().c;
if (cCount === 0) {
  const ins = db.prepare('INSERT INTO customers (restaurant_id, name, phone, address) VALUES (1, ?, ?, ?)');
  for (const c of clienti) ins.run(c.name, c.phone, c.address);
  console.log(`✅ Inseriti ${clienti.length} clienti.`);
} else {
  console.log(`⚠️  Clienti già presenti (${cCount}), nessun inserimento.`);
}

const dCount = db.prepare('SELECT COUNT(*) AS c FROM drivers').get().c;
if (dCount === 0) {
  const ins = db.prepare('INSERT INTO drivers (restaurant_id, name, phone) VALUES (1, ?, ?)');
  for (const d of fattorini) ins.run(d.name, d.phone);
  console.log(`✅ Inseriti ${fattorini.length} fattorini.`);
} else {
  console.log(`⚠️  Fattorini già presenti (${dCount}), nessun inserimento.`);
}

db.close();```

### FILE: seed-menu.js
```
// seed-menu.js
// Inserisce alcuni piatti di esempio. Sicuro: se il menu
// non è vuoto, si ferma senza duplicare nulla.

const db = require('./db');

const count = db.prepare('SELECT COUNT(*) AS c FROM menu_items').get().c;
if (count > 0) {
  console.log(`⚠️  Il menu contiene già ${count} piatti. Nessun inserimento.`);
  db.close();
  return;
}

const items = [
  { name: 'Margherita',       description: 'Pomodoro, mozzarella, basilico',            price_cents:  650, category: 'Pizze' },
  { name: 'Marinara',         description: 'Pomodoro, aglio, origano',                  price_cents:  550, category: 'Pizze' },
  { name: 'Diavola',          description: 'Pomodoro, mozzarella, salame piccante',     price_cents:  750, category: 'Pizze' },
  { name: 'Quattro Formaggi', description: 'Mozzarella, gorgonzola, fontina, parmigiano', price_cents: 850, category: 'Pizze' },
  { name: 'Coca-Cola 33cl',   description: 'Lattina',                                   price_cents:  300, category: 'Bevande' },
  { name: 'Acqua 50cl',       description: 'Bottiglietta',                              price_cents:  150, category: 'Bevande' },
  { name: 'Tiramisù',         description: 'Dolce della casa',                          price_cents:  450, category: 'Dolci' },
];

const insert = db.prepare(`
  INSERT INTO menu_items (name, description, price_cents, category, restaurant_id)
  VALUES (?, ?, ?, ?, 1)
`);

for (const it of items) {
  insert.run(it.name, it.description, it.price_cents, it.category);
}

console.log(`✅ Inseriti ${items.length} piatti nel menu.`);
db.close();```

### FILE: seed-settings.js
```
// seed-settings.js
// Inserisce le impostazioni di default. Sicuro da rilanciare:
// INSERT OR IGNORE non tocca i valori già presenti.

const db = require('./db');

const defaults = [
  // --- Identità della pizzeria ---
  ['nome_pizzeria',        'Da Mario'],
  ['telefono_pizzeria',    ''],
  ['indirizzo_pizzeria',   ''],
  ['messaggio_pie_pagina', 'Grazie e a presto! 🍕'],

  // --- Colori (codici esadecimali) ---
  ['colore_principale',    '#d32f2f'],  // rosso
  ['colore_secondario',    '#ffffff'],  // bianco
  ['colore_testo',         '#222222'],  // grigio scuro

  // --- Interruttori (1 = attivo, 0 = disattivo) ---
  ['consegne_attive',      '1'],
  ['asporto_attivo',       '1'],
  ['al_tavolo_attivo',     '0'],

  // --- Valuta ---
  ['valuta',               '€'],
];

const insert = db.prepare(`
  INSERT OR IGNORE INTO settings (restaurant_id, key, value)
  VALUES (1, ?, ?)
`);

let added = 0;
for (const [key, value] of defaults) {
  const info = insert.run(key, value);
  if (info.changes > 0) added++;
}

const total = db.prepare('SELECT COUNT(*) AS c FROM settings WHERE restaurant_id = 1').get().c;
console.log(`✅ Aggiunte ${added} impostazioni nuove. Totale in archivio: ${total}.`);
db.close();```

### FILE: server.js
```
const express = require('express');
const cors    = require('cors');
const path    = require('path');
const session = require('express-session');
const bcrypt  = require('bcryptjs');
const db      = require('./db');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const SqliteStore = require('better-sqlite3-session-store')(session);
const sessionDb = require('./db');
app.use(session({
  store: new SqliteStore({
    client: sessionDb,
    expired: { clear: true, intervalMs: 900000 }
  }),
  secret: process.env.SESSION_SECRET || (() => { console.warn('[WARN] SESSION_SECRET non impostato! Uso fallback INSICURO. Imposta SESSION_SECRET in produzione.'); return 'pizzeria-gestionale-secret-cambiami-in-produzione'; })(),
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 30 * 24 * 60 * 60 * 1000 }
}));) {
    req.session.userId = user.id; req.session.role = user.role; req.session.name = user.name; req.session.driverId = user.driver_id;
    res.json({ success: true, user: { name: user.name, role: user.role } });
  } else { res.status(401).json({ error: 'Credenziali non valide.' }); }
});
app.post('/api/logout', (req, res) => { req.session.destroy(); res.json({ success: true }); });
app.get('/api/me', (req, res) => { if (req.session.userId) res.json({ authenticated: true, user: { name: req.session.name, role: req.session.role } }); else res.json({ authenticated: false }); });
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api', requireAuth);

app.get('/api/users', requireRole(['admin']), (req, res) => { res.json(db.prepare(`SELECT u.id, u.username, u.name, u.role, u.driver_id, d.name AS driver_name, u.created_at FROM users u LEFT JOIN drivers d ON d.id = u.driver_id WHERE u.restaurant_id = 1`).all()); });
app.post('/api/users', requireRole(['admin']), (req, res) => {
  try {
    const { username, password, name, role, driver_id } = req.body;
    if (!username || !password || !name || !['admin', 'cassa', 'cucina', 'fattorino'].includes(role)) return res.status(400).json({ error: 'Dati non validi.' });
    const hash = bcrypt.hashSync(password, 10);
    const info = db.prepare(`INSERT INTO users (restaurant_id, username, password_hash, name, role, driver_id) VALUES (1, ?, ?, ?, ?, ?)`).run(username.trim(), hash, name.trim(), role, driver_id || null);
    res.status(201).json({ id: info.lastInsertRowid, username, name, role });
  } catch (err) { if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(400).json({ error: 'Username già esistente.' }); res.status(500).json({ error: 'Errore.' }); }
});
app.delete('/api/users/:id', requireRole(['admin']), (req, res) => { const id = parseInt(req.params.id, 10); if (id === req.session.userId) return res.status(400).json({ error: 'Non puoi eliminare te stesso.' }); db.prepare(`DELETE FROM users WHERE id = ?`).run(id); res.json({ success: true }); });

app.get('/api/settings', (req, res) => { const rows = db.prepare(`SELECT key, value FROM settings WHERE restaurant_id = 1`).all(); const settings = {}; for (const r of rows) settings[r.key] = r.value; res.json(settings); });
app.put('/api/settings', requireRole(['admin']), (req, res) => { const upsert = db.prepare(`INSERT INTO settings (restaurant_id, key, value) VALUES (1, ?, ?) ON CONFLICT (restaurant_id, key) DO UPDATE SET value = excluded.value`); const applyAll = db.transaction((entries) => { for (const [k, v] of entries) upsert.run(k, String(v)); }); applyAll(Object.entries(req.body)); res.json({ success: true }); });

app.get('/api/time-slots', (req, res) => {
  try {
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    const s = db.prepare(`SELECT key, value FROM settings WHERE restaurant_id = 1`).all();
    const settings = {}; for (const r of s) settings[r.key] = r.value;
    const capacity = parseInt(settings.slot_capacity) || 10;
    const interval = parseInt(settings.slot_interval_minutes) || 15;
    const openTime = settings.opening_time || '18:00';
    const closeTime = settings.closing_time || '23:30';
    const rows = db.prepare(`SELECT substr(o.scheduled_for, 12, 5) AS slot_time, SUM(oi.quantity) AS pizza_count FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN menu_items mi ON mi.id = oi.menu_item_id LEFT JOIN categories c ON c.id = mi.category_id WHERE o.restaurant_id = 1 AND o.status != 'annullato' AND substr(o.scheduled_for, 1, 10) = ? AND (c.name IS NULL OR LOWER(c.name) LIKE '%pizz%') GROUP BY o.scheduled_for`).all(date);
    const occupiedMap = {}; for (const r of rows) occupiedMap[r.slot_time] = r.pizza_count;
    const [oh, om] = openTime.split(':').map(Number); const [ch, cm] = closeTime.split(':').map(Number);
    const startM = oh * 60 + om; const endM = ch * 60 + cm;
    const slots = [];
    for (let m = startM; m < endM; m += interval) {
      const hh = String(Math.floor(m / 60)).padStart(2, '0');
      const mm = String(m % 60).padStart(2, '0');
      const timeStr = `${hh}:${mm}`;
      const occupied = occupiedMap[timeStr] || 0;
      const available = Math.max(0, capacity - occupied);
      const percentFree = capacity > 0 ? (available / capacity) * 100 : 0;
      let color = 'green';
      if (percentFree <= 10) color = 'red';
      else if (percentFree < 50) color = 'yellow';
      slots.push({ time: timeStr, occupied, capacity, available, percent_free: Math.round(percentFree), color, scheduled_for: `${date} ${timeStr}` });
    }
    res.json({ date, capacity, interval, opening_time: openTime, closing_time: closeTime, slots });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Errore slot.' }); }
});

app.get('/api/categories', (req, res) => { res.json(db.prepare(`SELECT * FROM categories WHERE restaurant_id = 1 ORDER BY sort_order ASC, name ASC`).all()); });
app.post('/api/categories', requireRole(['admin']), (req, res) => { const { name } = req.body; if (!name || name.trim() === '') return res.status(400).json({ error: 'Nome obbligatorio.' }); const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max FROM categories').get().max; const i = db.prepare(`INSERT INTO categories (restaurant_id, name, sort_order) VALUES (1, ?, ?)`).run(name.trim(), max + 1); res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(i.lastInsertRowid)); });
app.put('/api/categories/:id', requireRole(['admin']), (req, res) => { db.prepare(`UPDATE categories SET name = ? WHERE id = ?`).run(req.body.name.trim(), parseInt(req.params.id, 10)); res.json({ success: true }); });
app.delete('/api/categories/:id', requireRole(['admin']), (req, res) => { db.prepare(`DELETE FROM categories WHERE id = ?`).run(parseInt(req.params.id, 10)); res.json({ success: true }); });
app.patch('/api/categories/:id/move', requireRole(['admin']), (req, res) => {
  const id = parseInt(req.params.id, 10); const { direction } = req.body;
  const current = db.prepare('SELECT id, sort_order FROM categories WHERE id = ?').get(id);
  if (!current) return res.status(404).json({ error: 'Non trovato.' });
  let target = direction === 'up' ? db.prepare('SELECT id, sort_order FROM categories WHERE sort_order < ? ORDER BY sort_order DESC LIMIT 1').get(current.sort_order) : db.prepare('SELECT id, sort_order FROM categories WHERE sort_order > ? ORDER BY sort_order ASC LIMIT 1').get(current.sort_order);
  if (!target) return res.json({ success: true });
  db.transaction(() => { db.prepare('UPDATE categories SET sort_order = ? WHERE id = ?').run(target.sort_order, current.id); db.prepare('UPDATE categories SET sort_order = ? WHERE id = ?').run(current.sort_order, target.id); })();
  res.json({ success: true });
});

app.get('/api/menu', (req, res) => { res.json(db.prepare(`SELECT m.*, c.name AS category_name FROM menu_items m LEFT JOIN categories c ON c.id = m.category_id WHERE m.restaurant_id = 1 ORDER BY c.sort_order ASC, m.name ASC`).all()); });
app.post('/api/menu', requireRole(['admin']), (req, res) => { const i = db.prepare(`INSERT INTO menu_items (name, description, price_cents, category_id, restaurant_id) VALUES (?, ?, ?, ?, 1)`).run(req.body.name.trim(), req.body.description || null, Math.round(req.body.price_cents), req.body.category_id || null); res.status(201).json(db.prepare('SELECT * FROM menu_items WHERE id = ?').get(i.lastInsertRowid)); });
app.put('/api/menu/:id', requireRole(['admin']), (req, res) => { db.prepare(`UPDATE menu_items SET name = ?, description = ?, price_cents = ?, category_id = ? WHERE id = ?`).run(req.body.name.trim(), req.body.description || null, Math.round(req.body.price_cents), req.body.category_id || null, parseInt(req.params.id, 10)); res.json({ success: true }); });
app.patch('/api/menu/:id/availability', (req, res) => { db.prepare(`UPDATE menu_items SET is_available = ? WHERE id = ?`).run(req.body.is_available ? 1 : 0, parseInt(req.params.id, 10)); res.json({ success: true }); });
app.delete('/api/menu/:id', requireRole(['admin']), (req, res) => { try { db.prepare(`DELETE FROM menu_items WHERE id = ?`).run(parseInt(req.params.id, 10)); res.json({ success: true }); } catch(e) { res.status(409).json({ error: 'Piatto ordinato, non eliminabile.' }); } });

app.get('/api/ingredients', (req, res) => { res.json(db.prepare(`SELECT * FROM ingredients WHERE restaurant_id = 1 ORDER BY name`).all()); });
app.post('/api/ingredients', requireRole(['admin']), (req, res) => { const i = db.prepare(`INSERT INTO ingredients (restaurant_id, name, unit, cost_per_unit_cents, low_stock_threshold) VALUES (1, ?, ?, ?, ?)`).run(req.body.name.trim(), req.body.unit || 'g', Math.round(req.body.cost_per_unit_cents), Math.round(req.body.low_stock_threshold) || 1000); res.status(201).json(db.prepare('SELECT * FROM ingredients WHERE id = ?').get(i.lastInsertRowid)); });
app.put('/api/ingredients/:id', requireRole(['admin']), (req, res) => { db.prepare(`UPDATE ingredients SET name = ?, unit = ?, cost_per_unit_cents = ?, low_stock_threshold = ? WHERE id = ?`).run(req.body.name.trim(), req.body.unit, Math.round(req.body.cost_per_unit_cents), Math.round(req.body.low_stock_threshold) || 1000, parseInt(req.params.id, 10)); res.json({ success: true }); });
app.delete('/api/ingredients/:id', requireRole(['admin']), (req, res) => { try { db.prepare('DELETE FROM ingredients WHERE id = ?').run(parseInt(req.params.id, 10)); res.json({ success: true }); } catch (e) { res.status(409).json({ error: 'In uso.' }); } });
app.post('/api/ingredients/:id/stock', requireRole(['admin']), (req, res) => { const id = parseInt(req.params.id, 10); const { quantity } = req.body; if (!quantity || isNaN(quantity)) return res.status(400).json({ error: 'Quantità non valida.' }); db.prepare(`UPDATE ingredients SET stock_quantity = stock_quantity + ? WHERE id = ?`).run(parseInt(quantity, 10), id); res.json({ success: true }); });

app.get('/api/menu/:id/recipe', (req, res) => { res.json(db.prepare(`SELECT r.id, r.quantity, i.id AS ingredient_id, i.name, i.unit, i.cost_per_unit_cents FROM recipe_items r JOIN ingredients i ON i.id = r.ingredient_id WHERE r.menu_item_id = ?`).all(parseInt(req.params.id, 10))); });
app.post('/api/menu/:id/recipe', requireRole(['admin']), (req, res) => { const id = parseInt(req.params.id, 10); db.transaction(() => { db.prepare('DELETE FROM recipe_items WHERE menu_item_id = ?').run(id); const ins = db.prepare(`INSERT INTO recipe_items (restaurant_id, menu_item_id, ingredient_id, quantity) VALUES (1, ?, ?, ?)`); for (const i of req.body.items) ins.run(id, i.ingredient_id, i.quantity); })(); res.json({ success: true }); });

app.get('/api/customers', (req, res) => { const q = (req.query.q || '').trim(); const like = q ? `%${q}%` : null; res.json(db.prepare(`SELECT c.*, COUNT(o.id) AS order_count, COALESCE(SUM(o.total_cents), 0) AS total_spent_cents, MAX(o.created_at) AS last_order_date FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.status != 'annullato' WHERE c.restaurant_id = 1 AND (? IS NULL OR c.name LIKE ? OR c.phone LIKE ?) GROUP BY c.id ORDER BY last_order_date DESC, c.name ASC LIMIT 100`).all(like, like, like)); });
app.post('/api/customers', (req, res) => { const { name, phone, address, notes } = req.body; if (phone) { const ex = db.prepare('SELECT * FROM customers WHERE restaurant_id = 1 AND phone = ?').get(phone.trim()); if (ex) return res.status(200).json(ex); } const i = db.prepare(`INSERT INTO customers (restaurant_id, name, phone, address, notes) VALUES (1, ?, ?, ?, ?)`).run(name.trim(), phone || null, address || null, notes || null); res.status(201).json(db.prepare('SELECT * FROM customers WHERE id = ?').get(i.lastInsertRowid)); });

app.get('/api/drivers', (req, res) => { const act = req.query.active === '1'; res.json(db.prepare(`SELECT * FROM drivers WHERE restaurant_id = 1 ${act ? 'AND is_active = 1' : ''} ORDER BY name`).all()); });
app.post('/api/drivers', requireRole(['admin']), (req, res) => { const i = db.prepare(`INSERT INTO drivers (restaurant_id, name, phone) VALUES (1, ?, ?)`).run(req.body.name.trim(), req.body.phone || null); res.status(201).json(db.prepare('SELECT * FROM drivers WHERE id = ?').get(i.lastInsertRowid)); });
app.put('/api/drivers/:id', requireRole(['admin']), (req, res) => { db.prepare(`UPDATE drivers SET name = ?, phone = ? WHERE id = ?`).run(req.body.name.trim(), req.body.phone || null, parseInt(req.params.id, 10)); res.json({ success: true }); });
app.patch('/api/drivers/:id/active', requireRole(['admin']), (req, res) => { db.prepare(`UPDATE drivers SET is_active = ? WHERE id = ?`).run(req.body.is_active ? 1 : 0, parseInt(req.params.id, 10)); res.json({ success: true }); });
app.delete('/api/drivers/:id', requireRole(['admin']), (req, res) => { try { db.prepare('DELETE FROM drivers WHERE id = ?').run(parseInt(req.params.id, 10)); res.json({ success: true }); } catch (e) { res.status(409).json({ error: 'Fattorino usato in ordini.' }); } });

app.post('/api/orders', requireRole(['admin', 'cassa']), (req, res) => {
  try {
    const { customer_id, order_type, delivery_address, notes, items, scheduled_for } = req.body;
    if (!TIPI_VALIDI.includes(order_type) || !Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'Dati non validi.' });
    if (!scheduled_for) return res.status(400).json({ error: 'Orario (scheduled_for) obbligatorio.' });
    const getMenuItem = db.prepare(`SELECT id, name, price_cents, is_available FROM menu_items WHERE id = ?`);
    let total_cents = 0; const righePronte = [];
    for (const it of items) {
      const piatto = getMenuItem.get(it.menu_item_id);
      if (!piatto || !piatto.is_available) return res.status(400).json({ error: `Piatto non disponibile.` });
      let prezzoUnitario = piatto.price_cents; const modifiers = [];
      if (Array.isArray(it.modifiers)) {
        for (const mod of it.modifiers) {
          const ing = db.prepare('SELECT id FROM ingredients WHERE id = ?').get(mod.ingredient_id);
          if (!ing) continue;
          const adjustment = mod.action === 'add' ? (Math.round(mod.price_adjustment_cents) || 0) : 0;
          prezzoUnitario += adjustment; modifiers.push({ ingredient_id: mod.ingredient_id, action: mod.action, price_adjustment_cents: adjustment });
        }
      }
      total_cents += prezzoUnitario * it.quantity;
      righePronte.push({ menu_item_id: piatto.id, quantity: it.quantity, unit_price_cents: prezzoUnitario, notes: it.notes || null, modifiers });
    }
    const orderId = db.transaction(() => {
      const info = db.prepare(`INSERT INTO orders (restaurant_id, customer_id, order_type, status, total_cents, delivery_address, notes, scheduled_for) VALUES (1, ?, ?, 'nuovo', ?, ?, ?, ?)`).run(customer_id || null, order_type, total_cents, delivery_address || null, notes || null, scheduled_for);
      const insertItem = db.prepare(`INSERT INTO order_items (restaurant_id, order_id, menu_item_id, quantity, unit_price_cents, notes) VALUES (1, ?, ?, ?, ?, ?)`);
      const insertModifier = db.prepare(`INSERT INTO order_item_modifiers (restaurant_id, order_item_id, ingredient_id, action, price_adjustment_cents) VALUES (1, ?, ?, ?, ?)`);
      const getRecipe = db.prepare(`SELECT ingredient_id, quantity FROM recipe_items WHERE menu_item_id = ?`);
      const updateStock = db.prepare(`UPDATE ingredients SET stock_quantity = MAX(0, stock_quantity - ?) WHERE id = ?`);
      for (const r of righePronte) {
        const itemInfo = insertItem.run(info.lastInsertRowid, r.menu_item_id, r.quantity, r.unit_price_cents, r.notes);
        for (const mod of r.modifiers) insertModifier.run(itemInfo.lastInsertRowid, mod.ingredient_id, mod.action, mod.price_adjustment_cents);
        const recipe = getRecipe.all(r.menu_item_id);
        for (const ing of recipe) {
          let deductQty = ing.quantity * r.quantity;
          const modsForIng = r.modifiers.filter(m => m.ingredient_id === ing.ingredient_id);
          for (const m of modsForIng) { if (m.action === 'add') deductQty += 50 * r.quantity; if (m.action === 'remove') deductQty -= ing.quantity * r.quantity; }
          if (deductQty > 0) updateStock.run(deductQty, ing.ingredient_id);
        }
      }
      return info.lastInsertRowid;
    })();
    res.status(201).json(getOrderDetails(orderId));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Errore ordine.' }); }
});

app.get('/api/orders', (req, res) => { const status = req.query.status || null; const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200); const ordini = db.prepare(`SELECT o.*, c.name AS customer_name, d.name AS driver_name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN drivers d ON d.id = o.driver_id WHERE o.restaurant_id = 1 AND (? IS NULL OR o.status = ?) ORDER BY o.created_at DESC LIMIT ?`).all(status, status, limit); for (const o of ordini) o.items = db.prepare(`SELECT oi.*, mi.name AS menu_item_name FROM order_items oi JOIN menu_items mi ON mi.id = oi.menu_item_id WHERE oi.order_id = ?`).all(o.id); res.json(ordini); });
app.get('/api/orders/:id', (req, res) => { const ordine = getOrderDetails(parseInt(req.params.id, 10)); if (!ordine) return res.status(404).json({ error: 'Non trovato.' }); res.json(ordine); });
app.patch('/api/orders/:id/status', (req, res) => { db.prepare(`UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(req.body.status, parseInt(req.params.id, 10)); res.json({ success: true }); });
app.patch('/api/orders/:id/driver', (req, res) => { db.prepare(`UPDATE orders SET driver_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(req.body.driver_id, parseInt(req.params.id, 10)); res.json({ success: true }); });

app.get('/api/kitchen/orders', (req, res) => { const orders = db.prepare(`SELECT o.*, c.name AS customer_name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.restaurant_id = 1 AND o.status IN ('nuovo', 'in_preparazione', 'pronto') ORDER BY COALESCE(o.scheduled_for, o.created_at) ASC`).all(); for (const o of orders) { o.items = db.prepare(`SELECT oi.id, mi.name AS menu_item_name, oi.quantity, oi.notes FROM order_items oi JOIN menu_items mi ON mi.id = oi.menu_item_id WHERE oi.order_id = ?`).all(o.id); const getMods = db.prepare(`SELECT m.action, i.name AS ingredient_name FROM order_item_modifiers m JOIN ingredients i ON i.id = m.ingredient_id WHERE m.order_item_id = ?`); for (const item of o.items) item.modifiers = getMods.all(item.id); } res.json(orders); });

app.get('/api/driver/orders', requireRole(['fattorino']), (req, res) => { const driverId = req.session.driverId; if (!driverId) return res.json([]); const orders = db.prepare(`SELECT * FROM orders WHERE restaurant_id = 1 AND driver_id = ? AND status IN ('pronto', 'in_consegna') ORDER BY COALESCE(scheduled_for, created_at) ASC`).all(driverId); for (const o of orders) { o.items = db.prepare(`SELECT oi.id, mi.name AS menu_item_name, oi.quantity, oi.notes FROM order_items oi JOIN menu_items mi ON mi.id = oi.menu_item_id WHERE oi.order_id = ?`).all(o.id); } res.json(orders); });
app.patch('/api/driver/orders/:id/status', requireRole(['fattorino']), (req, res) => { const id = parseInt(req.params.id, 10); const driverId = req.session.driverId; const order = db.prepare(`SELECT id FROM orders WHERE id = ? AND driver_id = ?`).get(id, driverId); if (!order) return res.status(403).json({ error: 'Non autorizzato.' }); db.prepare(`UPDATE orders SET status = 'completato', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(id); res.json({ success: true }); });

app.get('/api/reports/sales', requireRole(['admin']), (req, res) => {
  try {
    const date = req.query.date || new Date().toISOString().split('T')[0];
    const orders = db.prepare(`SELECT id, total_cents FROM orders WHERE restaurant_id = 1 AND date(created_at) = ? AND status != 'annullato'`).all(date);
    let totalRevenue = 0; let totalFoodCost = 0;
    const getOrderItems = db.prepare(`SELECT id, menu_item_id, quantity FROM order_items WHERE order_id = ?`);
    const getRecipe = db.prepare(`SELECT ingredient_id, quantity FROM recipe_items WHERE menu_item_id = ?`);
    const getIngredientCost = db.prepare(`SELECT cost_per_unit_cents FROM ingredients WHERE id = ?`);
    const getModifiers = db.prepare(`SELECT ingredient_id, action FROM order_item_modifiers WHERE order_item_id = ?`);
    for (const order of orders) {
      totalRevenue += order.total_cents;
      const items = getOrderItems.all(order.id);
      for (const item of items) {
        const recipe = getRecipe.all(item.menu_item_id);
        const modifiers = getModifiers.all(item.id);
        for (const ing of recipe) {
          const ingredientData = getIngredientCost.get(ing.ingredient_id); if (!ingredientData) continue;
          let costForThisItem = (ing.quantity / 1000) * ingredientData.cost_per_unit_cents;
          const modForIng = modifiers.find(m => m.ingredient_id === ing.ingredient_id);
          if (modForIng) { if (modForIng.action === 'remove') costForThisItem = 0; else if (modForIng.action === 'add') costForThisItem += (50 / 1000) * ingredientData.cost_per_unit_cents; }
          totalFoodCost += costForThisItem * item.quantity;
        }
        for (const mod of modifiers) {
          if (mod.action === 'add' && !recipe.some(r => r.ingredient_id === mod.ingredient_id)) {
            const ingredientData = getIngredientCost.get(mod.ingredient_id);
            if (ingredientData) totalFoodCost += ((50 / 1000) * ingredientData.cost_per_unit_cents) * item.quantity;
          }
        }
      }
    }
    const grossMargin = totalRevenue - totalFoodCost;
    const marginPercent = totalRevenue > 0 ? Math.round((grossMargin / totalRevenue) * 100) : 0;
    const topItems = db.prepare(`SELECT mi.name, SUM(oi.quantity) AS total_qty, SUM(oi.quantity * oi.unit_price_cents) AS total_revenue_cents FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN menu_items mi ON mi.id = oi.menu_item_id WHERE o.restaurant_id = 1 AND date(o.created_at) = ? AND o.status != 'annullato' GROUP BY mi.id ORDER BY total_qty DESC LIMIT 5`).all(date);
    const byType = db.prepare(`SELECT order_type, COUNT(*) AS count, SUM(total_cents) AS revenue_cents FROM orders WHERE restaurant_id = 1 AND date(created_at) = ? AND status != 'annullato' GROUP BY order_type`).all(date);
    res.json({ date, summary: { order_count: orders.length, total_revenue_cents: totalRevenue, total_food_cost_cents: Math.round(totalFoodCost), gross_margin_cents: Math.round(grossMargin), margin_percent: marginPercent }, top_items: topItems, by_type: byType });
  } catch (err) { res.status(500).json({ error: 'Errore.' }); }
});

// ============================================================
// EXPORT CSV
// ============================================================

app.get('/api/export/orders.csv', requireRole(['admin']), (req, res) => {
  try {
    const date = req.query.date || null;
    let query = `SELECT o.id, o.created_at, o.scheduled_for, o.order_type, o.status, o.total_cents, c.name AS customer_name, c.phone AS customer_phone, o.delivery_address, d.name AS driver_name, o.notes FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN drivers d ON d.id = o.driver_id WHERE o.restaurant_id = 1`;
    const params = [];
    if (date) { query += ` AND date(o.created_at) = ?`; params.push(date); }
    query += ` ORDER BY o.created_at DESC`;
    const orders = db.prepare(query).all(...params);

    const getItems = db.prepare(`SELECT oi.quantity, mi.name, oi.notes FROM order_items oi JOIN menu_items mi ON mi.id = oi.menu_item_id WHERE oi.order_id = ?`);

    let csv = 'ID Ordine;Data;Ora;Orario Richiesto;Tipo;Stato;Cliente;Telefono;Indirizzo;Fattorino;Totale (€);Piatti;Note\n';
    const sep = ';';
    for (const o of orders) {
      const items = getItems.all(o.id);
      const itemsStr = items.map(i => `${i.quantity}x ${i.name}${i.notes ? ' (' + i.notes + ')' : ''}`).join(' | ');
      const dateObj = new Date(o.created_at);
      const dataStr = dateObj.toLocaleDateString('it-IT');
      const oraStr = dateObj.toLocaleTimeString('it-IT', {hour:'2-digit', minute:'2-digit'});
      const schedStr = o.scheduled_for ? o.scheduled_for.substring(11, 16) : '';
      const totStr = (o.total_cents / 100).toFixed(2).replace('.', ',');
      const row = [o.id, dataStr, oraStr, schedStr, o.order_type, o.status, (o.customer_name || '').replace(/;/g, ','), o.customer_phone || '', (o.delivery_address || '').replace(/;/g, ','), o.driver_name || '', totStr, itemsStr.replace(/;/g, ','), (o.notes || '').replace(/;/g, ',').replace(/\n/g, ' ')];
      csv += row.join(sep) + '\n';
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ordini_${date || 'tutti'}.csv"`);
    res.send('\uFEFF' + csv);
  } catch(err) { res.status(500).json({ error: 'Errore esportazione ordini.' }); }
});

app.get('/api/export/reports.csv', requireRole(['admin']), (req, res) => {
  try {
    const query = `SELECT date(o.created_at) as data, COUNT(o.id) as ordini, SUM(o.total_cents) as totale_cents FROM orders o WHERE o.restaurant_id = 1 AND o.status != 'annullato' GROUP BY date(o.created_at) ORDER BY data DESC LIMIT 31`;
    const rows = db.prepare(query).all();
    
    const getOrdersForDate = db.prepare(`SELECT id FROM orders WHERE restaurant_id = 1 AND date(created_at) = ? AND status != 'annullato'`);
    const getOrderItems = db.prepare(`SELECT id, menu_item_id, quantity FROM order_items WHERE order_id = ?`);
    const getRecipe = db.prepare(`SELECT ingredient_id, quantity FROM recipe_items WHERE menu_item_id = ?`);
    const getIngredientCost = db.prepare(`SELECT cost_per_unit_cents FROM ingredients WHERE id = ?`);
    const getModifiers = db.prepare(`SELECT ingredient_id, action FROM order_item_modifiers WHERE order_item_id = ?`);

    const sep = ';';
    let csv = 'Data;Numero Ordini;Incasso Totale (€);Costo Cibo (€);Margine Lordo (€)\n';
    
    for (const r of rows) {
      const [y, m, d] = r.data.split('-');
      const dataIt = `${d}/${m}/${y}`;
      const tot = (r.totale_cents / 100).toFixed(2).replace('.', ',');
      
      let totalFoodCost = 0;
      const orders = getOrdersForDate.all(r.data);
      for (const order of orders) {
        const items = getOrderItems.all(order.id);
        for (const item of items) {
          const recipe = getRecipe.all(item.menu_item_id);
          const modifiers = getModifiers.all(item.id);
          for (const ing of recipe) {
            const ingData = getIngredientCost.get(ing.ingredient_id);
            if (!ingData) continue;
            let c = (ing.quantity / 1000) * ingData.cost_per_unit_cents;
            const mod = modifiers.find(m => m.ingredient_id === ing.ingredient_id);
            if (mod) { if (mod.action === 'remove') c = 0; else if (mod.action === 'add') c += (50 / 1000) * ingData.cost_per_unit_cents; }
            totalFoodCost += c * item.quantity;
          }
          for (const mod of modifiers) {
            if (mod.action === 'add' && !recipe.some(rx => rx.ingredient_id === mod.ingredient_id)) {
              const ingData = getIngredientCost.get(mod.ingredient_id);
              if (ingData) totalFoodCost += ((50 / 1000) * ingData.cost_per_unit_cents) * item.quantity;
            }
          }
        }
      }
      
      const fc = (totalFoodCost / 100).toFixed(2).replace('.', ',');
      const marg = ((r.totale_cents - totalFoodCost) / 100).toFixed(2).replace('.', ',');
      csv += [dataIt, r.ordini, tot, fc, marg].join(sep) + '\n';
    }
    
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="report_vendite.csv"');
    res.send('\uFEFF' + csv);
  } catch(err) { res.status(500).json({ error: 'Errore esportazione report.' }); }
});


// ============================================================
// CASSA — pagamenti e turni
// ============================================================

app.get('/api/cassa/orders', requireRole(['admin', 'cassa']), (req, res) => {
  const orders = db.prepare(`
    SELECT o.*, c.name AS customer_name
    FROM orders o
    LEFT JOIN customers c ON c.id = o.customer_id
    WHERE o.restaurant_id = 1
      AND o.status != 'annullato'
      AND o.payment_status IN ('non_pagato', 'pagato')
    ORDER BY o.created_at DESC
    LIMIT 100
  `).all();
  for (const o of orders) {
    o.items = db.prepare(`
      SELECT oi.id, oi.quantity, oi.unit_price_cents, mi.name AS menu_item_name
      FROM order_items oi
      JOIN menu_items mi ON mi.id = oi.menu_item_id
      WHERE oi.order_id = ?
    `).all(o.id);
  }
  res.json(orders);
});

app.get('/api/cassa/shift', requireRole(['admin', 'cassa']), (req, res) => {
  const shift = db.prepare(`
    SELECT * FROM cash_shifts
    WHERE restaurant_id = 1 AND status = 'aperto'
    ORDER BY opened_at DESC LIMIT 1
  `).get();
  if (!shift) return res.json(null);
  const totals = db.prepare(`
    SELECT
      COALESCE(SUM(amount_cents), 0) AS total,
      COALESCE(SUM(CASE WHEN method = 'contanti' THEN amount_cents ELSE 0 END), 0) AS contanti
    FROM payments WHERE shift_id = ?
  `).get(shift.id);
  shift.total_incassato_cents = totals.total;
  shift.totale_contanti_cents = totals.contanti;
  res.json(shift);
});

app.post('/api/cassa/shift/open', requireRole(['admin', 'cassa']), (req, res) => {
  const existing = db.prepare(`SELECT id FROM cash_shifts WHERE restaurant_id = 1 AND status = 'aperto'`).get();
  if (existing) return res.status(400).json({ error: "C'e gia un turno aperto. Chiudilo prima." });
  const float = parseInt(req.body.opening_float_cents, 10) || 0;
  const i = db.prepare(`
    INSERT INTO cash_shifts (restaurant_id, opened_by_user_id, opening_float_cents, status)
    VALUES (1, ?, ?, 'aperto')
  `).run(req.session.userId, float);
  res.json(db.prepare('SELECT * FROM cash_shifts WHERE id = ?').get(i.lastInsertRowid));
});

app.post('/api/cassa/shift/close', requireRole(['admin', 'cassa']), (req, res) => {
  const shift = db.prepare(`SELECT * FROM cash_shifts WHERE restaurant_id = 1 AND status = 'aperto' ORDER BY opened_at DESC LIMIT 1`).get();
  if (!shift) return res.status(400).json({ error: 'Nessun turno aperto da chiudere.' });
  const totals = db.prepare(`
    SELECT
      COALESCE(SUM(amount_cents), 0) AS total,
      COALESCE(SUM(CASE WHEN method = 'contanti' THEN amount_cents ELSE 0 END), 0) AS contanti
    FROM payments WHERE shift_id = ?
  `).get(shift.id);
  const expected = shift.opening_float_cents + totals.contanti;
  const declared = parseInt(req.body.declared_cash_cents, 10);
  if (isNaN(declared)) return res.status(400).json({ error: 'Importo dichiarato non valido.' });
  const diff = declared - expected;
  db.prepare(`
    UPDATE cash_shifts
    SET closed_at = datetime('now'), declared_cash_cents = ?, expected_cash_cents = ?, difference_cents = ?, status = 'chiuso'
    WHERE id = ?
  `).run(declared, expected, diff, shift.id);
  res.json({ success: true, difference_cents: diff, expected_cents: expected, declared_cents: declared });
});

app.post('/api/cassa/pay/:orderId', requireRole(['admin', 'cassa']), (req, res) => {
  const orderId = parseInt(req.params.orderId, 10);
  const method = req.body.method;
  if (!['contanti', 'carta', 'satispay', 'altro'].includes(method)) {
    return res.status(400).json({ error: 'Metodo di pagamento non valido.' });
  }
  const order = db.prepare(`SELECT * FROM orders WHERE id = ? AND restaurant_id = 1`).get(orderId);
  if (!order) return res.status(404).json({ error: 'Ordine non trovato.' });
  if (order.payment_status === 'pagato') return res.status(400).json({ error: 'Ordine gia pagato.' });
  const shift = db.prepare(`SELECT id FROM cash_shifts WHERE restaurant_id = 1 AND status = 'aperto'`).get();
  if (!shift) return res.status(400).json({ error: 'Nessun turno di cassa aperto.' });
  db.transaction(() => {
    db.prepare(`
      INSERT INTO payments (restaurant_id, order_id, amount_cents, method, cashier_user_id, shift_id)
      VALUES (1, ?, ?, ?, ?, ?)
    `).run(orderId, order.total_cents, method, req.session.userId, shift.id);
    db.prepare(`UPDATE orders SET payment_status = 'pagato', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(orderId);
  })();
  res.json({ success: true });
});



// ============================================================
// REPORT PAGAMENTI + EXPORT CSV PAGAMENTI
// ============================================================

app.get('/api/reports/payments', requireRole(['admin', 'cassa']), (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const payments = db.prepare(`
    SELECT p.*, u.name AS cashier_name, c.name AS customer_name
    FROM payments p
    LEFT JOIN users u ON u.id = p.cashier_user_id
    LEFT JOIN orders o ON o.id = p.order_id
    LEFT JOIN customers c ON c.id = o.customer_id
    WHERE p.restaurant_id = 1 AND date(p.paid_at) = date(?)
    ORDER BY p.paid_at DESC
  `).all(date);
  const summary = {
    total_cents: 0, count: 0,
    by_method: {
      contanti: { amount: 0, count: 0 },
      carta: { amount: 0, count: 0 },
      satispay: { amount: 0, count: 0 },
      altro: { amount: 0, count: 0 }
    }
  };
  const byCashier = {};
  for (const p of payments) {
    summary.total_cents += p.amount_cents;
    summary.count += 1;
    if (summary.by_method[p.method]) {
      summary.by_method[p.method].amount += p.amount_cents;
      summary.by_method[p.method].count += 1;
    }
    const k = p.cashier_name || 'Sconosciuto';
    if (!byCashier[k]) byCashier[k] = { name: k, total_cents: 0, count: 0 };
    byCashier[k].total_cents += p.amount_cents;
    byCashier[k].count += 1;
  }
  const shifts = db.prepare(`
    SELECT * FROM cash_shifts
    WHERE restaurant_id = 1 AND date(opened_at) = date(?)
    ORDER BY opened_at
  `).all(date);
  res.json({ date, summary, by_cashier: Object.values(byCashier), shifts });
});

app.get('/api/export/payments.csv', requireRole(['admin']), (req, res) => {
  const from = req.query.from || req.query.date || new Date().toISOString().slice(0, 10);
  const to = req.query.to || from;
  const rows = db.prepare(`
    SELECT p.id, p.paid_at, p.amount_cents, p.method,
           o.id AS order_id, c.name AS customer_name,
           u.name AS cashier_name, s.id AS shift_id
    FROM payments p
    LEFT JOIN orders o ON o.id = p.order_id
    LEFT JOIN customers c ON c.id = o.customer_id
    LEFT JOIN users u ON u.id = p.cashier_user_id
    LEFT JOIN cash_shifts s ON s.id = p.shift_id
    WHERE p.restaurant_id = 1 AND date(p.paid_at) BETWEEN date(?) AND date(?)
    ORDER BY p.paid_at
  `).all(from, to);
  const sep = ';';
  const esc = (v) => {
    if (v == null) return '';
    const s = String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  let csv = ['Data', 'Ora', 'Ordine', 'Cliente', 'Importo (EUR)', 'Metodo', 'Cassiere', 'Turno'].join(sep) + '\n';
  for (const r of rows) {
    const d = new Date(r.paid_at);
    const dataStr = d.toLocaleDateString('it-IT');
    const oraStr = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const importo = (r.amount_cents / 100).toFixed(2).replace('.', ',');
    csv += [
      dataStr, oraStr, r.order_id, esc(r.customer_name || 'Occasionale'),
      importo, r.method, esc(r.cashier_name || ''), r.shift_id || ''
    ].join(sep) + '\n';
  }
  const filename = `pagamenti_${from}${from === to ? '' : '_' + to}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('\uFEFF' + csv);
});



// ============================================================
// RIMBORSI
// ============================================================

app.post('/api/cassa/refund/:orderId', requireRole(['admin', 'cassa']), (req, res) => {
  const orderId = parseInt(req.params.orderId, 10);
  const reason = (req.body.reason || '').trim().slice(0, 200) || null;

  const order = db.prepare(`SELECT * FROM orders WHERE id = ? AND restaurant_id = 1`).get(orderId);
  if (!order) return res.status(404).json({ error: 'Ordine non trovato.' });
  if (order.payment_status === 'rimborsato') return res.status(400).json({ error: 'Ordine gia rimborsato.' });
  if (order.payment_status !== 'pagato') return res.status(400).json({ error: 'Ordine non pagato: non posso rimborsare.' });

  const shift = db.prepare(`SELECT id FROM cash_shifts WHERE restaurant_id = 1 AND status = 'aperto'`).get();
  if (!shift) return res.status(400).json({ error: 'Nessun turno di cassa aperto.' });

  const originalPayment = db.prepare(`
    SELECT * FROM payments WHERE order_id = ? AND amount_cents > 0 ORDER BY paid_at DESC LIMIT 1
  `).get(orderId);
  if (!originalPayment) return res.status(400).json({ error: 'Pagamento originale non trovato.' });

  db.transaction(() => {
    db.prepare(`
      INSERT INTO payments (restaurant_id, order_id, amount_cents, method, cashier_user_id, shift_id, notes)
      VALUES (1, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      -Math.abs(originalPayment.amount_cents),
      originalPayment.method,
      req.session.userId,
      shift.id,
      reason ? 'RIMBORSO: ' + reason : 'RIMBORSO'
    );
    db.prepare(`UPDATE orders SET payment_status = 'rimborsato', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(orderId);
  })();

  res.json({ success: true, refunded_cents: Math.abs(originalPayment.amount_cents), method: originalPayment.method });
});



// ============================================================
// HARDENING — log, annullamento, report fuso orario
// ============================================================
const { log: writeLog } = require('./lib-helpers');

// Route: log applicativo (solo admin)
app.get('/api/admin/logs', requireRole(['admin']), (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
  const category = req.query.category || null;
  const logs = db.prepare(`
    SELECT * FROM app_logs
    WHERE restaurant_id = 1 AND (? IS NULL OR category = ?)
    ORDER BY created_at DESC LIMIT ?
  `).all(category, category, limit);
  res.json(logs);
});

// Route: annullamento ordine
app.post('/api/orders/:id/cancel', requireRole(['admin', 'cassa']), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const reason = (req.body.reason || '').trim().slice(0, 200) || null;
  const order = db.prepare(`SELECT * FROM orders WHERE id = ? AND restaurant_id = 1`).get(id);
  if (!order) return res.status(404).json({ error: 'Ordine non trovato.' });
  if (order.status === 'annullato') return res.status(400).json({ error: 'Ordine gia annullato.' });
  if (order.payment_status === 'pagato') return res.status(400).json({ error: 'Ordine pagato: fai prima un rimborso dalla Cassa.' });
  db.prepare(`UPDATE orders SET status = 'annullato', annullato_at = datetime('now'), annullato_motivo = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(reason, id);
  writeLog(db, 'info', 'ordine', `Ordine #${id} annullato`, { reason });
  res.json({ success: true });
});

// Route: report vendite con fuso orario corretto (Italia)
app.get('/api/reports/sales-tz', requireRole(['admin']), (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const month = parseInt(date.substring(5, 7), 10);
  const offsetHours = (month >= 4 && month <= 10) ? 2 : 1;
  const orders = db.prepare(`
    SELECT o.*, c.name AS customer_name
    FROM orders o
    LEFT JOIN customers c ON c.id = o.customer_id
    WHERE o.restaurant_id = 1
      AND o.status != 'annullato'
      AND date(datetime(o.created_at, '+${offsetHours} hours')) = date(?)
  `).all(date);
  for (const o of orders) {
    o.items = db.prepare(`SELECT oi.*, mi.name AS menu_item_name FROM order_items oi JOIN menu_items mi ON mi.id = oi.menu_item_id WHERE oi.order_id = ?`).all(o.id);
  }
  const total_revenue_cents = orders.reduce((s, o) => s + o.total_cents, 0);
  res.json({ date, offset_hours: offsetHours, order_count: orders.length, total_revenue_cents, orders });
});


app.listen(PORT, () => console.log(`\n🍕 Server in ascolto su http://localhost:${PORT}\n`));
```

### FILE: whatsapp-templates.js
```
// Definizione template WhatsApp. I nomi e i parametri devono combaciare
// ESATTAMENTE con quelli approvati su Meta Business.
module.exports = {
  ordine_confermato: {
    description: 'Conferma ordine al cliente',
    params: ['nome', 'id', 'totale', 'riepilogo'],
    // Testo solo per mock e documentazione. Il vero testo è su Meta.
    mockText: 'Ciao {nome}, grazie per aver scelto noi! Il tuo ordine #{id} è confermato. Totale: {totale}. Riepilogo: {riepilogo}. Buona serata!'
  },
  ordine_in_preparazione: {
    description: 'Ordine in preparazione',
    params: ['nome', 'id'],
    mockText: 'Ciao {nome}, il tuo ordine #{id} è in preparazione. Ti avvisiamo appena è pronto!'
  },
  ordine_pronto: {
    description: 'Ordine pronto',
    params: ['nome', 'id', 'tipo'],
    mockText: 'Ciao {nome}, il tuo ordine #{id} ({tipo}) è pronto!'
  },
  rider_in_arrivo: {
    description: 'Rider partito',
    params: ['nome', 'id', 'rider'],
    mockText: 'Ciao {nome}, il rider {rider} è partito con il tuo ordine #{id}. Arriva tra pochi minuti!'
  }
};
```

### FILE: whatsapp.js
```
// whatsapp.js — Invio messaggi WhatsApp (mock o reale via Meta Cloud API)
const db = require('./db');
const templates = require('./whatsapp-templates');

function getSetting(key, def = '') {
  const r = db.prepare(`SELECT value FROM settings WHERE restaurant_id = 1 AND key = ?`).get(key);
  return r ? r.value : def;
}

function isEnabled() {
  return getSetting('whatsapp_enabled', '0') === '1'
    && getSetting('whatsapp_phone_number_id', '') !== ''
    && getSetting('whatsapp_access_token', '') !== '';
}

// Sostituisce {nome}, {id}, ecc con i valori
function fillTemplate(text, params) {
  return text.replace(/\{(\w+)\}/g, (_, k) => params[k] != null ? String(params[k]) : '');
}

// Pulisce numero: solo cifre, aggiunge 39 se cellulare italiano
function cleanPhone(phone) {
  if (!phone) return null;
  let c = String(phone).replace(/[^0-9]/g, '');
  if (c.startsWith('0039')) c = c.slice(4);
  if (c.startsWith('39') && c.length > 11) c = c.slice(2);
  if (c.startsWith('3') && c.length >= 9 && c.length <= 11) return '39' + c;
  if (c.length >= 9) return c;
  return null;
}

function logMessage(opts) {
  const stmt = db.prepare(`
    INSERT INTO whatsapp_messages
      (restaurant_id, order_id, direction, phone, template_name, message_text, status, external_id, error)
    VALUES (1, ?, 'out', ?, ?, ?, ?, ?, ?)
  `);
  const i = stmt.run(
    opts.orderId || null,
    opts.phone,
    opts.templateName || null,
    opts.text || null,
    opts.status,
    opts.externalId || null,
    opts.error || null
  );
  return i.lastInsertRowid;
}

/**
 * Invia un template. In mock mode logga soltanto.
 * Restituisce {mock: true} oppure {mock: false, externalId}.
 */
async function sendTemplate({ to, templateName, params, orderId }) {
  const phone = cleanPhone(to);
  if (!phone) {
    logMessage({ orderId, phone: to, templateName, text: '', status: 'skipped', error: 'Numero non valido' });
    return { skipped: true, reason: 'invalid_phone' };
  }
  const tpl = templates[templateName];
  if (!tpl) {
    logMessage({ orderId, phone, templateName, text: '', status: 'error', error: 'Template sconosciuto' });
    return { error: 'unknown_template' };
  }

  // MOCK MODE
  if (!isEnabled()) {
    const text = fillTemplate(tpl.mockText, params);
    logMessage({ orderId, phone, templateName, text, status: 'mock' });
    console.log(`[WhatsApp MOCK] → ${phone} | ${templateName} | ${text}`);
    return { mock: true, text };
  }

  // REALE
  const phoneNumberId = getSetting('whatsapp_phone_number_id');
  const accessToken = getSetting('whatsapp_access_token');
  const url = `https://graph.facebook.com/v20.0/${phoneNumberId}/messages`;
  const body = {
    messaging_product: 'whatsapp',
    to: phone,
    type: 'template',
    template: {
      name: templateName,
      language: { code: 'it' },
      components: [{
        type: 'body',
        parameters: tpl.params.map(p => ({ type: 'text', text: String(params[p] != null ? params[p] : '') }))
      }]
    }
  };

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + accessToken
      },
      body: JSON.stringify(body)
    });
    const data = await resp.json();
    if (!resp.ok) {
      const errMsg = (data.error && data.error.message) || 'Errore Meta';
      logMessage({ orderId, phone, templateName, text: '', status: 'error', error: errMsg });
      console.error('[WhatsApp] Errore:', errMsg);
      return { error: errMsg };
    }
    const externalId = data.messages && data.messages[0] && data.messages[0].id;
    logMessage({ orderId, phone, templateName, text: '', status: 'sent', externalId });
    return { sent: true, externalId };
  } catch (e) {
    logMessage({ orderId, phone, templateName, text: '', status: 'error', error: e.message });
    console.error('[WhatsApp] Fetch error:', e.message);
    return { error: e.message };
  }
}

// Recupera dati ordine per i template
function loadOrderContext(orderId) {
  const order = db.prepare(`
    SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
    WHERE o.id = ? AND o.restaurant_id = 1
  `).get(orderId);
  if (!order) return null;
  const items = db.prepare(`
    SELECT oi.quantity, mi.name FROM order_items oi
    JOIN menu_items mi ON mi.id = oi.menu_item_id
    WHERE oi.order_id = ?
  `).all(orderId);
  order._items = items;
  return order;
}

function formatEuro(cents) {
  return (cents / 100).toFixed(2).replace('.', ',') + ' €';
}

function typeLabel(t) {
  return { asporto: 'asporto', consegna: 'consegna', al_tavolo: 'al tavolo' }[t] || t;
}

async function onOrderCreated(orderId) {
  const order = loadOrderContext(orderId);
  if (!order || !order.customer_phone) return;
  const riepilogo = order._items.map(i => i.quantity + 'x ' + i.name).join(', ');
  return sendTemplate({
    to: order.customer_phone,
    templateName: 'ordine_confermato',
    orderId,
    params: {
      nome: order.customer_name || 'cliente',
      id: order.id,
      totale: formatEuro(order.total_cents),
      riepilogo: riepilogo || '—'
    }
  });
}

async function onStatusChange(orderId, newStatus) {
  const order = loadOrderContext(orderId);
  if (!order || !order.customer_phone) return;
  const nome = order.customer_name || 'cliente';
  if (newStatus === 'in_preparazione') {
    return sendTemplate({ to: order.customer_phone, templateName: 'ordine_in_preparazione', orderId, params: { nome, id: order.id } });
  }
  if (newStatus === 'pronto') {
    return sendTemplate({ to: order.customer_phone, templateName: 'ordine_pronto', orderId, params: { nome, id: order.id, tipo: typeLabel(order.order_type) } });
  }
  if (newStatus === 'in_consegna') {
    const driver = order.driver_id ? db.prepare(`SELECT name FROM drivers WHERE id = ?`).get(order.driver_id) : null;
    return sendTemplate({ to: order.customer_phone, templateName: 'rider_in_arrivo', orderId, params: { nome, id: order.id, rider: (driver && driver.name) || 'il nostro rider' } });
  }
}

// Verifica firma HMAC del webhook Meta
function verifyWebhookSignature(rawBody, signatureHeader) {
  const crypto = require('crypto');
  const secret = getSetting('whatsapp_app_secret', '');
  if (!secret) return true; // se non configurato, non blocchiamo
  if (!signatureHeader) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  try { return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader)); }
  catch { return false; }
}

module.exports = { sendTemplate, onOrderCreated, onStatusChange, verifyWebhookSignature, isEnabled, getSetting };
```

## DATABASE: SCHEMA E NUMERO RIGHE
/workspaces/gestionale-pizzeria/node_modules/better-sqlite3/lib/methods/wrappers.js:5
	return this[cppdb].prepare(sql, this, false, false);
	                   ^

SqliteError: no such column: "table" - should this be a string literal in single-quotes?
    at Database.prepare (/workspaces/gestionale-pizzeria/node_modules/better-sqlite3/lib/methods/wrappers.js:5:21)
    at [eval]:3:21
    at runScriptInThisContext (node:internal/vm:219:10)
    at node:internal/process/execution:451:12
    at [eval]-wrapper:6:24
    at runScriptInContext (node:internal/process/execution:449:60)
    at evalFunction (node:internal/process/execution:283:30)
    at evalTypeScript (node:internal/process/execution:295:3)
    at node:internal/main/eval_string:71:3 {
  code: 'SQLITE_ERROR'
}

Node.js v24.22.2

## IMPOSTAZIONI SALVATE (tabella settings)
- `al_tavolo_attivo` = `0`
- `asporto_attivo` = `1`
- `closing_time` = `23:30`
- `colore_principale` = `#1e88e5`
- `colore_secondario` = `#ffffff`
- `colore_testo` = `#222222`
- `consegne_attive` = `1`
- `indirizzo_pizzeria` = ``
- `messaggio_pie_pagina` = `Grazie e a presto! 🍕`
- `nome_pizzeria` = `PizzaPlanet Belpasso`
- `opening_time` = `18:00`
- `slot_capacity` = `10`
- `slot_interval_minutes` = `15`
- `telefono_pizzeria` = ``
- `valuta` = `€`
- `whatsapp_access_token` = ``
- `whatsapp_business_name` = ``
- `whatsapp_enabled` = `0`
- `whatsapp_phone_number_id` = ``
- `whatsapp_webhook_verify_token` = `pizzeria-verify-0hu77v31az`

## DIPENDENZE (package.json)
```json
{
  "name": "gestionale-pizzeria",
  "version": "1.0.0",
  "description": "Gestionale per pizzeria - MVP",
  "main": "index.js",
  "scripts": {
    "test": "echo \"Error: no test specified\" && exit 1",
    "start": "node server.js"
  },
  "repository": {
    "type": "git",
    "url": "git+https://github.com/Alezeys/gestionale-pizzeria.git"
  },
  "keywords": [],
  "author": "",
  "license": "ISC",
  "type": "commonjs",
  "bugs": {
    "url": "https://github.com/Alezeys/gestionale-pizzeria/issues"
  },
  "homepage": "https://github.com/Alezeys/gestionale-pizzeria#readme",
  "dependencies": {
    "bcryptjs": "^3.0.3",
    "better-sqlite3": "^13.2.0",
    "better-sqlite3-session-store": "^0.1.0",
    "cors": "^2.8.6",
    "express": "^5.3.0",
    "express-session": "^1.19.0",
    "node-schedule": "^2.1.2"
  },
  "engines": {
    "node": ">=20.0.0"
  }
}```
