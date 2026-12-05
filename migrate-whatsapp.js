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
