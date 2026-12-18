const express = require('express');
const cors    = require('cors');
const path    = require('path');
const session = require('express-session');
const multer = require('multer');
const webpush = require('web-push');
const QRCode = require('qrcode');

function getVapidKeys() {
  const pub = db.prepare("SELECT value FROM settings WHERE restaurant_id = 1 AND key = 'vapid_public'").get();
  const priv = db.prepare("SELECT value FROM settings WHERE restaurant_id = 1 AND key = 'vapid_private'").get();
  if (pub && priv) return { publicKey: pub.value, privateKey: priv.value };
  const keys = webpush.generateVAPIDKeys();
  const upsert = db.prepare("INSERT INTO settings (restaurant_id, key, value) VALUES (1, ?, ?) ON CONFLICT (restaurant_id, key) DO UPDATE SET value = excluded.value");
  upsert.run('vapid_public', keys.publicKey);
  upsert.run('vapid_private', keys.privateKey);
  console.log('[push] VAPID keys generate e salvate in settings');
  return keys;
}

async function sendPushToRole(role, payload) {
  try {
    const subs = db.prepare('SELECT * FROM push_subscriptions WHERE restaurant_id = 1 AND role = ?').all(role);
    if (subs.length === 0) return;
    const keys = getVapidKeys();
    webpush.setVapidDetails('mailto:pizzaplanet@example.com', keys.publicKey, keys.privateKey);
    for (const s of subs) {
      const sub = { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } };
      try {
        await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 3600 });
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(s.id);
          console.log('[push] rimossa subscrizione scaduta id=' + s.id);
        } else {
          console.error('[push] errore invio a id=' + s.id + ':', e.statusCode || e.message);
        }
      }
    }
  } catch (e) { console.error('[push] sendPushToRole errore:', e.message); }
}


const fs = require('fs');
const INVOICES_DIR = process.env.DB_PATH
  ? path.join(path.dirname(path.resolve(process.env.DB_PATH)), 'invoices')
  : path.join(__dirname, 'invoices');
if (!fs.existsSync(INVOICES_DIR)) fs.mkdirSync(INVOICES_DIR, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, INVOICES_DIR),
    filename: (req, file, cb) => {
      const ts = Date.now();
      const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, ts + '_' + safe);
    }
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Solo PDF ammessi'));
  }
});

const uploadPdf = (req, res, next) => {
  upload.single('pdf')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
};

function logError(source, err, context) {
  try {
    const msg = (err && err.message) || String(err);
    const stack = (err && err.stack) || null;
    const ctx = context ? (typeof context === 'string' ? context : JSON.stringify(context)) : null;
    db.prepare(`INSERT INTO app_errors (restaurant_id, level, source, message, stack, context) VALUES (1, 'error', ?, ?, ?, ?)`).run(source || 'unknown', msg.slice(0, 2000), stack ? stack.slice(0, 5000) : null, ctx ? ctx.slice(0, 2000) : null);
  } catch (_) { /* silenzioso */ }
}

function qtyToBase(quantity, invoiceUnit, ingredientUnit) {
  if (invoiceUnit === ingredientUnit) return quantity;
  if (ingredientUnit === 'g' && invoiceUnit === 'kg') return quantity * 1000;
  if (ingredientUnit === 'ml' && invoiceUnit === 'L') return quantity * 1000;
  if (ingredientUnit === 'ml' && invoiceUnit === 'l') return quantity * 1000;
  throw new Error('Unità ' + invoiceUnit + ' non compatibile con ingrediente (' + ingredientUnit + ')');
}


const bcrypt  = require('bcryptjs');
const db      = require('./db');
require("./backup-scheduler");

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const SqliteStore = require('better-sqlite3-session-store')(session);
app.use(session({
  store: new SqliteStore({
    client: db,
    expired: { clear: true, intervalMs: 900000 }
  }),
  secret: process.env.SESSION_SECRET || (() => { console.warn('[WARN] SESSION_SECRET non impostato! Uso fallback INSICURO. Imposta SESSION_SECRET in produzione.'); return 'pizzeria-gestionale-secret-cambiami-in-produzione'; })(),
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 30 * 24 * 60 * 60 * 1000 }
}));

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare(`SELECT * FROM users WHERE username = ?`).get(username);
  if (user && bcrypt.compareSync(password, user.password_hash)) {
    req.session.userId = user.id; req.session.role = user.role; req.session.name = user.name; req.session.driverId = user.driver_id;
    res.json({ success: true, user: { name: user.name, role: user.role } });
  } else { res.status(401).json({ error: 'Credenziali non valide.' }); }
});
app.post('/api/logout', (req, res) => { req.session.destroy(); res.json({ success: true }); });
app.get('/api/me', (req, res) => { if (req.session.userId) res.json({ authenticated: true, user: { name: req.session.name, role: req.session.role } }); else res.json({ authenticated: false }); });
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

function getOrderDetails(orderId) {
  const ordine = db.prepare(`SELECT o.*, c.name AS customer_name, d.name AS driver_name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN drivers d ON d.id = o.driver_id WHERE o.id = ? AND o.restaurant_id = 1`).get(orderId);
  if (!ordine) return null;
  const items = db.prepare(`SELECT oi.id, oi.menu_item_id, mi.name AS menu_item_name, oi.second_menu_item_id, mi2.name AS second_menu_item_name, oi.quantity, oi.unit_price_cents, oi.notes, oi.size FROM order_items oi JOIN menu_items mi ON mi.id = oi.menu_item_id LEFT JOIN menu_items mi2 ON mi2.id = oi.second_menu_item_id WHERE oi.order_id = ?`).all(orderId);
  const getMods = db.prepare(`SELECT m.id, m.action, m.price_adjustment_cents, m.half, i.name AS ingredient_name FROM order_item_modifiers m JOIN ingredients i ON i.id = m.ingredient_id WHERE m.order_item_id = ?`);
  for (const item of items) item.modifiers = getMods.all(item.id);
  ordine.items = items;
  return ordine;
}

function requireAuth(req, res, next) {
  if (req.session.userId) return next();
  res.status(401).json({ error: 'Non autorizzato.' });
}

function requireRole(roles) {
  return (req, res, next) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Non autorizzato.' });
    if (!roles.includes(req.session.role)) return res.status(403).json({ error: 'Permessi insufficienti.' });
    next();
  };
}

// ==== CAPACITY HELPER ====
function roundUp50(cents) { return Math.ceil(cents / 50) * 50; }

function getCapacityForSlot(date, time, globalDefault) {
  const ov = db.prepare('SELECT capacity FROM slot_capacity_overrides WHERE restaurant_id = 1 AND date = ? AND time = ?').get(date, time);
  return ov ? ov.capacity : globalDefault;
}

// ==== CAPACITY OVERRIDES (admin) ====
app.get('/api/capacity/overrides', requireRole(['admin']), (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const rows = db.prepare('SELECT * FROM slot_capacity_overrides WHERE restaurant_id = 1 AND date = ? ORDER BY time').all(date);
  res.json({ date, overrides: rows });
});
app.put('/api/capacity/overrides', requireRole(['admin']), (req, res) => {
  const { date, time, capacity } = req.body;
  if (!date || !time) return res.status(400).json({ error: 'date e time obbligatori.' });
  const cap = parseInt(capacity, 10);
  if (isNaN(cap) || cap < 0) return res.status(400).json({ error: 'capacity non valida.' });
  db.prepare("INSERT INTO slot_capacity_overrides (restaurant_id, date, time, capacity) VALUES (1, ?, ?, ?) ON CONFLICT(restaurant_id, date, time) DO UPDATE SET capacity = excluded.capacity").run(date, time, cap);
  res.json({ success: true });
});
app.delete('/api/capacity/overrides', requireRole(['admin']), (req, res) => {
  const { date, time } = req.body;
  if (!date || !time) return res.status(400).json({ error: 'date e time obbligatori.' });
  db.prepare('DELETE FROM slot_capacity_overrides WHERE restaurant_id = 1 AND date = ? AND time = ?').run(date, time);
  res.json({ success: true });
});

// ==== PUBLIC MENU (no auth) ====
app.get('/api/public/menu', (req, res) => {
  try {
    const restaurant = db.prepare("SELECT key, value FROM settings WHERE restaurant_id = 1 AND key IN ('nome_pizzeria','telefono_pizzeria','indirizzo_pizzeria','messaggio_pie_pagina','valuta')").all();
    const rmap = {}; for (const r of restaurant) rmap[r.key] = r.value;
    const items = db.prepare(`SELECT m.id, m.name, m.description, m.price_cents, m.allergens, c.name AS category_name, c.sort_order AS category_sort FROM menu_items m LEFT JOIN categories c ON c.id = m.category_id WHERE m.restaurant_id = 1 AND m.is_archived = 0 AND m.is_available = 1 ORDER BY c.sort_order ASC, m.name ASC`).all();
    const getSizes = db.prepare(`SELECT size, price_cents FROM menu_item_sizes WHERE menu_item_id = ? AND is_available = 1 ORDER BY CASE size WHEN 'baby' THEN 1 WHEN 'normale' THEN 2 WHEN 'maxi' THEN 3 WHEN 'teglia' THEN 4 END`);
    for (const it of items) it.sizes = getSizes.all(it.id);
    // Raggruppa per categoria
    const cats = {};
    for (const it of items) {
      const catName = it.category_name || 'Altro';
      if (!cats[catName]) cats[catName] = [];
      cats[catName].push(it);
    }
    res.json({
      restaurant: rmap,
      categories: Object.entries(cats).map(([name, items]) => ({ name, items }))
    });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Errore.' }); }
});

app.get('/api/qr.svg', async (req, res) => {
  try {
    const text = req.query.text || '';
    const size = Math.min(1000, Math.max(100, parseInt(req.query.size, 10) || 300));
    if (!text) return res.status(400).json({ error: 'text obbligatorio.' });
    const svg = await QRCode.toString(text, { type: 'svg', width: size, margin: 2, color: { dark: '#000000', light: '#ffffff' } });
    res.type('image/svg+xml').send(svg);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Errore generazione QR.' }); }
});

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

// PATCH /api/users/:id/password — admin only (reset senza old password)
app.patch('/api/users/:id/password', requireRole(['admin']), (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { new_password } = req.body;
    if (!new_password || typeof new_password !== 'string' || new_password.length < 8) {
      return res.status(400).json({ error: 'La nuova password deve avere almeno 8 caratteri.' });
    }
    const user = db.prepare('SELECT id FROM users WHERE id = ? AND restaurant_id = 1').get(id);
    if (!user) return res.status(404).json({ error: 'Utente non trovato.' });
    const hash = bcrypt.hashSync(new_password, 10);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id);
    res.json({ success: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Errore.' }); }
});

// PATCH /api/me/password — qualsiasi utente autenticato (richiede old_password)
app.patch('/api/me/password', (req, res) => {
  try {
    const { old_password, new_password } = req.body;
    if (!old_password || !new_password) return res.status(400).json({ error: 'Compila tutti i campi.' });
    if (typeof new_password !== 'string' || new_password.length < 8) {
      return res.status(400).json({ error: 'La nuova password deve avere almeno 8 caratteri.' });
    }
    const userId = req.session.userId;
    const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
    if (!user) return res.status(401).json({ error: 'Utente non trovato.' });
    if (!bcrypt.compareSync(old_password, user.password_hash)) {
      return res.status(400).json({ error: 'Password attuale non valida.' });
    }
    const hash = bcrypt.hashSync(new_password, 10);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
    res.json({ success: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Errore.' }); }
});

// ==== FORNITORI ====
app.get('/api/suppliers', requireRole(['admin']), (req, res) => {
  const q = (req.query.q || '').trim();
  const like = q ? `%${q}%` : null;
  const rows = db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM invoices i WHERE i.supplier_id = s.id) AS invoice_count, (SELECT COUNT(*) FROM invoices i WHERE i.supplier_id = s.id AND i.is_paid = 0) AS unpaid_count FROM suppliers s WHERE s.restaurant_id = 1 AND (? IS NULL OR s.name LIKE ?) ORDER BY s.name`).all(like, like);
  res.json(rows);
});
app.get('/api/suppliers/:id', requireRole(['admin']), (req, res) => {
  const s = db.prepare('SELECT * FROM suppliers WHERE id = ? AND restaurant_id = 1').get(parseInt(req.params.id, 10));
  if (!s) return res.status(404).json({ error: 'Fornitore non trovato.' });
  res.json(s);
});
app.post('/api/suppliers', requireRole(['admin']), (req, res) => {
  const { name, vat_number, tax_code, address, phone, email, notes } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Nome obbligatorio.' });
  try {
    const i = db.prepare(`INSERT INTO suppliers (restaurant_id, name, vat_number, tax_code, address, phone, email, notes) VALUES (1, ?, ?, ?, ?, ?, ?, ?)`).run(name.trim(), vat_number||null, tax_code||null, address||null, phone||null, email||null, notes||null);
    res.status(201).json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(i.lastInsertRowid));
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Fornitore con questo nome già esistente.' });
    res.status(500).json({ error: 'Errore.' });
  }
});
app.put('/api/suppliers/:id', requireRole(['admin']), (req, res) => {
  const { name, vat_number, tax_code, address, phone, email, notes } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Nome obbligatorio.' });
  try {
    db.prepare(`UPDATE suppliers SET name=?, vat_number=?, tax_code=?, address=?, phone=?, email=?, notes=? WHERE id=? AND restaurant_id=1`).run(name.trim(), vat_number||null, tax_code||null, address||null, phone||null, email||null, notes||null, parseInt(req.params.id, 10));
    res.json({ success: true });
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Nome duplicato.' });
    res.status(500).json({ error: 'Errore.' });
  }
});
app.delete('/api/suppliers/:id', requireRole(['admin']), (req, res) => {
  try {
    db.prepare('DELETE FROM suppliers WHERE id = ? AND restaurant_id = 1').run(parseInt(req.params.id, 10));
    res.json({ success: true });
  } catch (e) {
    if (e.code && e.code.startsWith('SQLITE_CONSTRAINT')) return res.status(409).json({ error: 'Fornitore con fatture collegate, non eliminabile.' });
    res.status(500).json({ error: 'Errore.' });
  }
});

// ==== FATTURE ====
app.get('/api/invoices', requireRole(['admin']), (req, res) => {
  const supplierId = req.query.supplier_id ? parseInt(req.query.supplier_id, 10) : null;
  const paidFilter = req.query.paid === '1' ? 1 : req.query.paid === '0' ? 0 : null;
  const month = req.query.month || null;
  let sql = `SELECT i.*, s.name AS supplier_name FROM invoices i JOIN suppliers s ON s.id = i.supplier_id WHERE i.restaurant_id = 1`;
  const params = [];
  if (supplierId) { sql += ' AND i.supplier_id = ?'; params.push(supplierId); }
  if (paidFilter !== null) { sql += ' AND i.is_paid = ?'; params.push(paidFilter); }
  if (month) { sql += " AND substr(i.invoice_date, 1, 7) = ?"; params.push(month); }
  sql += ' ORDER BY i.invoice_date DESC, i.id DESC';
  res.json(db.prepare(sql).all(...params));
});
app.get('/api/invoices/:id', requireRole(['admin']), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const inv = db.prepare('SELECT i.*, s.name AS supplier_name FROM invoices i JOIN suppliers s ON s.id = i.supplier_id WHERE i.id = ? AND i.restaurant_id = 1').get(id);
  if (!inv) return res.status(404).json({ error: 'Fattura non trovata.' });
  inv.items = db.prepare('SELECT ii.*, ing.name AS ingredient_name FROM invoice_items ii LEFT JOIN ingredients ing ON ing.id = ii.ingredient_id WHERE ii.invoice_id = ? ORDER BY ii.id').all(id);
  res.json(inv);
});
app.get('/api/invoices/:id/pdf', requireRole(['admin']), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const inv = db.prepare('SELECT pdf_path FROM invoices WHERE id = ? AND restaurant_id = 1').get(id);
  if (!inv || !inv.pdf_path) return res.status(404).json({ error: 'PDF non trovato.' });
  if (!fs.existsSync(inv.pdf_path)) return res.status(404).json({ error: 'File non presente sul disco.' });
  res.download(inv.pdf_path);
});
app.post('/api/invoices', requireRole(['admin']), uploadPdf, (req, res) => {
  try {
    if (!req.body.data) return res.status(400).json({ error: 'Dati mancanti.' });
    const data = JSON.parse(req.body.data);
    const { supplier_id, invoice_number, invoice_date, due_date, items, notes } = data;
    if (!supplier_id || !invoice_number || !invoice_date) return res.status(400).json({ error: 'Fornitore, numero e data obbligatori.' });
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'Almeno una riga obbligatoria.' });
    const supplier = db.prepare('SELECT id FROM suppliers WHERE id = ? AND restaurant_id = 1').get(parseInt(supplier_id, 10));
    if (!supplier) return res.status(400).json({ error: 'Fornitore non valido.' });
    const rows = [];
    let sumImponibile = 0, sumIva = 0;
    for (const it of items) {
      const qty = Number(it.quantity) || 0;
      const unitPrice = Math.round(Number(it.unit_price_cents) || 0);
      const ivaPct = Math.round(Number(it.iva_percent) || 22);
      const imponibile = Math.round(qty * unitPrice);
      const iva = Math.round(imponibile * ivaPct / 100);
      sumImponibile += imponibile; sumIva += iva;
      rows.push({ ingredient_id: it.ingredient_id || null, description: it.description || null, quantity: qty, unit: it.unit || null, unit_price_cents: unitPrice, iva_percent: ivaPct, imponibile_cents: imponibile, iva_cents: iva, total_cents: imponibile + iva });
    }
    const totalCents = sumImponibile + sumIva;
    const pdfPath = req.file ? req.file.path : null;
    const invoiceId = db.transaction(() => {
      const info = db.prepare(`INSERT INTO invoices (restaurant_id, supplier_id, invoice_number, invoice_date, due_date, total_imponibile_cents, total_iva_cents, total_cents, pdf_path, notes) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(parseInt(supplier_id, 10), invoice_number.trim(), invoice_date, due_date || null, sumImponibile, sumIva, totalCents, pdfPath, notes || null);
      const insItem = db.prepare(`INSERT INTO invoice_items (restaurant_id, invoice_id, ingredient_id, description, quantity, unit, unit_price_cents, iva_percent, imponibile_cents, iva_cents, total_cents) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const r of rows) insItem.run(info.lastInsertRowid, r.ingredient_id, r.description, r.quantity, r.unit, r.unit_price_cents, r.iva_percent, r.imponibile_cents, r.iva_cents, r.total_cents);
      for (const r of rows) {
        if (!r.ingredient_id) continue;
        const ing = db.prepare('SELECT unit FROM ingredients WHERE id = ?').get(r.ingredient_id);
        if (!ing) continue;
        let baseQty;
        try { baseQty = qtyToBase(r.quantity, r.unit || ing.unit, ing.unit); }
        catch (e) { throw new Error('Riga ' + (r.description || r.ingredient_id) + ': ' + e.message); }
        db.prepare('UPDATE ingredients SET stock_quantity = stock_quantity + ? WHERE id = ?').run(Math.round(baseQty), r.ingredient_id);
      }
      return info.lastInsertRowid;
    })();
    const created = db.prepare('SELECT i.*, s.name AS supplier_name FROM invoices i JOIN suppliers s ON s.id = i.supplier_id WHERE i.id = ?').get(invoiceId);
    created.items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id').all(invoiceId);
    res.status(201).json(created);
  } catch (e) {
    if (req.file && fs.existsSync(req.file.path)) { try { fs.unlinkSync(req.file.path); } catch (_) {} }
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Fattura con questo numero già esistente per il fornitore.' });
    console.error(e);
    res.status(500).json({ error: e.message || 'Errore.' });
  }
});
app.put('/api/invoices/:id', requireRole(['admin']), uploadPdf, (req, res) => {
  const id = parseInt(req.params.id, 10);
  try {
    const existing = db.prepare('SELECT * FROM invoices WHERE id = ? AND restaurant_id = 1').get(id);
    if (!existing) return res.status(404).json({ error: 'Fattura non trovata.' });
    if (!req.body.data) return res.status(400).json({ error: 'Dati mancanti.' });
    const data = JSON.parse(req.body.data);
    const { supplier_id, invoice_number, invoice_date, due_date, items, notes } = data;
    if (!supplier_id || !invoice_number || !invoice_date) return res.status(400).json({ error: 'Fornitore, numero e data obbligatori.' });
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'Almeno una riga obbligatoria.' });
    const rows = [];
    let sumImponibile = 0, sumIva = 0;
    for (const it of items) {
      const qty = Number(it.quantity) || 0;
      const unitPrice = Math.round(Number(it.unit_price_cents) || 0);
      const ivaPct = Math.round(Number(it.iva_percent) || 22);
      const imponibile = Math.round(qty * unitPrice);
      const iva = Math.round(imponibile * ivaPct / 100);
      sumImponibile += imponibile; sumIva += iva;
      rows.push({ ingredient_id: it.ingredient_id || null, description: it.description || null, quantity: qty, unit: it.unit || null, unit_price_cents: unitPrice, iva_percent: ivaPct, imponibile_cents: imponibile, iva_cents: iva, total_cents: imponibile + iva });
    }
    const totalCents = sumImponibile + sumIva;
    const newPdfPath = req.file ? req.file.path : existing.pdf_path;
    db.transaction(() => {
      const oldItems = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(id);
      for (const it of oldItems) {
        if (!it.ingredient_id) continue;
        const ing = db.prepare('SELECT unit FROM ingredients WHERE id = ?').get(it.ingredient_id);
        if (!ing) continue;
        let baseQty;
        try { baseQty = qtyToBase(it.quantity, it.unit || ing.unit, ing.unit); } catch (e) { continue; }
        db.prepare('UPDATE ingredients SET stock_quantity = stock_quantity - ? WHERE id = ?').run(Math.round(baseQty), it.ingredient_id);
      }
      db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id);
      db.prepare(`UPDATE invoices SET supplier_id=?, invoice_number=?, invoice_date=?, due_date=?, total_imponibile_cents=?, total_iva_cents=?, total_cents=?, pdf_path=?, notes=? WHERE id=?`).run(parseInt(supplier_id, 10), invoice_number.trim(), invoice_date, due_date || null, sumImponibile, sumIva, totalCents, newPdfPath, notes || null, id);
      const insItem = db.prepare(`INSERT INTO invoice_items (restaurant_id, invoice_id, ingredient_id, description, quantity, unit, unit_price_cents, iva_percent, imponibile_cents, iva_cents, total_cents) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const r of rows) insItem.run(id, r.ingredient_id, r.description, r.quantity, r.unit, r.unit_price_cents, r.iva_percent, r.imponibile_cents, r.iva_cents, r.total_cents);
      for (const r of rows) {
        if (!r.ingredient_id) continue;
        const ing = db.prepare('SELECT unit FROM ingredients WHERE id = ?').get(r.ingredient_id);
        if (!ing) continue;
        let baseQty;
        try { baseQty = qtyToBase(r.quantity, r.unit || ing.unit, ing.unit); }
        catch (e) { throw new Error('Riga ' + (r.description || r.ingredient_id) + ': ' + e.message); }
        db.prepare('UPDATE ingredients SET stock_quantity = stock_quantity + ? WHERE id = ?').run(Math.round(baseQty), r.ingredient_id);
      }
    })();
    if (req.file && existing.pdf_path && existing.pdf_path !== newPdfPath && fs.existsSync(existing.pdf_path)) {
      try { fs.unlinkSync(existing.pdf_path); } catch (_) {}
    }
    res.json({ success: true });
  } catch (e) {
    if (req.file && fs.existsSync(req.file.path)) { try { fs.unlinkSync(req.file.path); } catch (_) {} }
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Numero fattura già esistente per il fornitore.' });
    console.error(e);
    res.status(500).json({ error: e.message || 'Errore.' });
  }
});
app.patch('/api/invoices/:id/paid', requireRole(['admin']), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { is_paid, paid_method } = req.body;
  const paidAt = is_paid ? new Date().toISOString().slice(0,10) : null;
  db.prepare('UPDATE invoices SET is_paid = ?, paid_at = ?, paid_method = ? WHERE id = ? AND restaurant_id = 1').run(is_paid ? 1 : 0, paidAt, is_paid ? (paid_method || null) : null, id);
  res.json({ success: true });
});
app.delete('/api/invoices/:id', requireRole(['admin']), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND restaurant_id = 1').get(id);
  if (!inv) return res.status(404).json({ error: 'Fattura non trovata.' });
  try {
    db.transaction(() => {
      const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(id);
      for (const it of items) {
        if (!it.ingredient_id) continue;
        const ing = db.prepare('SELECT unit FROM ingredients WHERE id = ?').get(it.ingredient_id);
        if (!ing) continue;
        let baseQty;
        try { baseQty = qtyToBase(it.quantity, it.unit || ing.unit, ing.unit); } catch (e) { continue; }
        db.prepare('UPDATE ingredients SET stock_quantity = stock_quantity - ? WHERE id = ?').run(Math.round(baseQty), it.ingredient_id);
      }
      db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
    })();
    if (inv.pdf_path && fs.existsSync(inv.pdf_path)) { try { fs.unlinkSync(inv.pdf_path); } catch (_) {} }
    res.json({ success: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Errore.' });
  }
});

// ==== ERROR LOG (self-hosted) ====
app.get('/api/errors', requireRole(['admin']), (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
  const rows = db.prepare(`SELECT * FROM app_errors WHERE restaurant_id = 1 ORDER BY created_at DESC LIMIT ?`).all(limit);
  res.json(rows);
});
app.delete('/api/errors', requireRole(['admin']), (req, res) => {
  const days = parseInt(req.query.days, 10) || 30;
  const r = db.prepare(`DELETE FROM app_errors WHERE restaurant_id = 1 AND created_at < datetime('now', '-' || ? || ' days')`).run(days);
  res.json({ deleted: r.changes });
});

// ==== PREPARAZIONE CUCINA ====
// Genera i task di preparazione per una data (default oggi).
// Logica:
//   consumo_medio_14gg = somma consumo ingredienti / 14
//   fattore_giorno = ven/sab 1.5x, dom-gio 1x
//   quantity_to_prep = max(0, consumo_previsto - stock_attuale)
//   priority = urgente se stock=0 o < soglia/2; alta se stock < consumo; normale altrimenti
app.post('/api/prep-tasks/generate', requireRole(['admin','cucina']), (req, res) => {
  try {
    const targetDate = (req.body && req.body.date) || new Date().toISOString().slice(0, 10);
    const dow = new Date(targetDate + 'T12:00:00').getDay(); // 0=dom, 6=sab
    const factor = (dow === 5 || dow === 6) ? 1.5 : 1.0;
    const ingRows = db.prepare('SELECT id, name, unit, stock_quantity, low_stock_threshold, prep_time_min, prep_complexity FROM ingredients WHERE restaurant_id = 1').all();
    const startDate = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    let created = 0, updated = 0, skipped = 0;
    for (const ing of ingRows) {
      // Consumo 14gg: somma delle quantita' (in unita' base) consumate da ricette negli ordini completati
      const consumed = db.prepare(`SELECT COALESCE(SUM(ri.quantity * oi.quantity), 0) AS q FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN recipe_items ri ON ri.menu_item_id = oi.menu_item_id WHERE o.restaurant_id = 1 AND o.status != 'annullato' AND date(o.created_at) >= ? AND ri.ingredient_id = ?`).get(startDate, ing.id).q;
      const avgDaily = consumed / 14;
      const expected = Math.round(avgDaily * factor);
      if (expected === 0 && ing.stock_quantity >= ing.low_stock_threshold) { skipped++; continue; }
      const toPrep = Math.max(0, expected - ing.stock_quantity);
      if (toPrep === 0 && ing.stock_quantity > ing.low_stock_threshold) { skipped++; continue; }
      let priority = 'normale';
      if (ing.stock_quantity === 0 || ing.stock_quantity < Math.round(ing.low_stock_threshold / 2)) priority = 'urgente';
      else if (ing.stock_quantity < expected) priority = 'alta';
      const existing = db.prepare('SELECT id FROM prep_tasks WHERE restaurant_id = 1 AND ingredient_id = ? AND target_date = ?').get(ing.id, targetDate);
      if (existing) {
        db.prepare('UPDATE prep_tasks SET quantity_to_prep=?, priority=?, prep_time_min=?, complexity=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(toPrep, priority, ing.prep_time_min || 1, ing.prep_complexity || 1, existing.id);
        updated++;
      } else {
        db.prepare('INSERT INTO prep_tasks (restaurant_id, ingredient_id, target_date, quantity_to_prep, unit, priority, prep_time_min, complexity) VALUES (1, ?, ?, ?, ?, ?, ?, ?)').run(ing.id, targetDate, toPrep, ing.unit, priority, ing.prep_time_min || 1, ing.prep_complexity || 1);
        created++;
      }
    }
    res.json({ date: targetDate, created, updated, skipped, total_ingredients: ingRows.length });
  } catch (err) { logError('POST /api/prep-tasks/generate', err); res.status(500).json({ error: err.message }); }
});

app.get('/api/prep-tasks', requireRole(['admin','cucina']), (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const rows = db.prepare(`SELECT t.*, i.name AS ingredient_name, i.stock_quantity FROM prep_tasks t JOIN ingredients i ON i.id = t.ingredient_id WHERE t.restaurant_id = 1 AND t.target_date = ? ORDER BY CASE t.priority WHEN 'urgente' THEN 1 WHEN 'alta' THEN 2 ELSE 3 END, t.prep_time_min DESC, t.id`).all(date);
  res.json({ date, tasks: rows });
});

app.patch('/api/prep-tasks/:id', requireRole(['admin','cucina']), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { status, quantity_prepped, notes } = req.body;
  const ex = db.prepare('SELECT id FROM prep_tasks WHERE id = ? AND restaurant_id = 1').get(id);
  if (!ex) return res.status(404).json({ error: 'Task non trovato.' });
  const VALID_STATUS = ['da_fare','in_corso','fatto','saltato'];
  if (status && !VALID_STATUS.includes(status)) return res.status(400).json({ error: 'Stato non valido.' });
  const fields = []; const params = [];
  if (status) { fields.push('status = ?'); params.push(status); }
  if (quantity_prepped !== undefined) { fields.push('quantity_prepped = ?'); params.push(parseInt(quantity_prepped, 10) || 0); }
  if (notes !== undefined) { fields.push('notes = ?'); params.push(notes || null); }
  if (fields.length === 0) return res.status(400).json({ error: 'Nessun campo da aggiornare.' });
  fields.push('updated_at = CURRENT_TIMESTAMP');
  params.push(id);
  db.prepare('UPDATE prep_tasks SET ' + fields.join(', ') + ' WHERE id = ?').run(...params);
  res.json({ success: true });
});

app.delete('/api/prep-tasks/:id', requireRole(['admin']), (req, res) => {
  db.prepare('DELETE FROM prep_tasks WHERE id = ? AND restaurant_id = 1').run(parseInt(req.params.id, 10));
  res.json({ success: true });
});

// ==== NEARBY / CLUSTERING ====
// Dato una zona e una data, raggruppa ordini di consegna per slot (HH:MM)
app.get('/api/orders/nearby', requireRole(['admin','cassa']), (req, res) => {
  try {
    const date = req.query.date || new Date().toISOString().slice(0,10);
    const zoneId = req.query.zone_id ? parseInt(req.query.zone_id, 10) : null;
    const exclude = req.query.exclude ? parseInt(req.query.exclude, 10) : null;
    if (!zoneId) return res.status(400).json({ error: 'zone_id obbligatorio.' });
    let sql = `SELECT o.id, o.order_type, o.status, o.scheduled_for, o.delivery_address, o.delivery_lat, o.delivery_lng, o.zone_id, o.driver_id, c.name AS customer_name, d.name AS driver_name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN drivers d ON d.id = o.driver_id WHERE o.restaurant_id = 1 AND o.order_type = 'consegna' AND o.status != 'annullato' AND substr(o.scheduled_for, 1, 10) = ? AND o.zone_id = ?`;
    const params = [date, zoneId];
    if (exclude) { sql += ' AND o.id != ?'; params.push(exclude); }
    sql += ' ORDER BY o.scheduled_for ASC';
    const rows = db.prepare(sql).all(...params);
    const bySlot = {};
    for (const r of rows) {
      const slotTime = (r.scheduled_for || '').substr(11, 5);
      if (!slotTime) continue;
      if (!bySlot[slotTime]) bySlot[slotTime] = [];
      bySlot[slotTime].push({ id: r.id, customer: r.customer_name || '(nessun cliente)', address: r.delivery_address, lat: r.delivery_lat, lng: r.delivery_lng, status: r.status, driver_name: r.driver_name });
    }
    let suggestedSlot = null, suggestedCount = 0;
    for (const [t, arr] of Object.entries(bySlot)) {
      if (arr.length > suggestedCount) { suggestedCount = arr.length; suggestedSlot = t; }
    }
    res.json({
      date, zone_id: zoneId, total_orders: rows.length,
      by_slot: Object.entries(bySlot).map(([t, arr]) => ({ slot: t, count: arr.length, orders: arr })),
      suggested_slot: suggestedSlot,
      suggested_count: suggestedCount
    });
  } catch (err) { logError('GET /api/orders/nearby', err, req.query); res.status(500).json({ error: 'Errore.' }); }
});

// Raggruppamento per assegnazione fattorini: tutti gli ordini consegna "pronti" o "in_consegna" di oggi,
// raggruppati per (zone_id, slot). Suggerisce quanti fattorini servono.
app.get('/api/orders/groupable', requireRole(['admin','cassa']), (req, res) => {
  try {
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    const rows = db.prepare(`SELECT o.id, o.status, o.scheduled_for, o.zone_id, o.delivery_address, o.delivery_lat, o.delivery_lng, o.driver_id, z.name AS zone_name, z.color AS zone_color, c.name AS customer_name, d.name AS driver_name FROM orders o LEFT JOIN zones z ON z.id = o.zone_id LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN drivers d ON d.id = o.driver_id WHERE o.restaurant_id = 1 AND o.order_type = 'consegna' AND o.status IN ('pronto','in_consegna') AND substr(o.scheduled_for, 1, 10) = ? ORDER BY o.scheduled_for ASC`).all(date);
    // Raggruppo per (zona, slot)
    const groups = {};
    for (const r of rows) {
      const slot = (r.scheduled_for || '').substr(11, 5);
      const zid = r.zone_id || 0;
      const key = zid + '|' + slot;
      if (!groups[key]) groups[key] = { zone_id: zid, zone_name: r.zone_name || 'Senza zona', zone_color: r.zone_color || '#999', slot: slot, orders: [] };
      groups[key].orders.push({ id: r.id, customer: r.customer_name, address: r.delivery_address, status: r.status, lat: r.delivery_lat, lng: r.delivery_lng, driver_id: r.driver_id, driver_name: r.driver_name });
    }
    const list = Object.values(groups).map(g => ({ ...g, count: g.orders.length, unassigned: g.orders.filter(o => !o.driver_id).length }));
    list.sort((a, b) => a.slot.localeCompare(b.slot));
    res.json({ date, groups: list });
  } catch (err) { logError('GET /api/orders/groupable', err, req.query); res.status(500).json({ error: 'Errore.' }); }
});

// ==== ZONE ====
app.get('/api/zones', requireRole(['admin','cassa']), (req, res) => {
  const rows = db.prepare(`SELECT z.*, (SELECT COUNT(*) FROM customers WHERE zone_id = z.id) AS customer_count, (SELECT COUNT(*) FROM orders WHERE zone_id = z.id AND status != 'annullato' AND date(created_at) >= date('now','-30 day')) AS order_count_30d FROM zones z WHERE z.restaurant_id = 1 ORDER BY z.name`).all();
  res.json(rows);
});
app.post('/api/zones', requireRole(['admin']), (req, res) => {
  const { name, color, notes } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Nome obbligatorio.' });
  try {
    const i = db.prepare(`INSERT INTO zones (restaurant_id, name, color, notes) VALUES (1, ?, ?, ?)`).run(name.trim(), color || '#1976d2', notes || null);
    res.status(201).json(db.prepare('SELECT * FROM zones WHERE id = ?').get(i.lastInsertRowid));
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Zona con questo nome già esistente.' });
    console.error(e); res.status(500).json({ error: 'Errore.' });
  }
});
app.put('/api/zones/:id', requireRole(['admin']), (req, res) => {
  const { name, color, notes } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Nome obbligatorio.' });
  try {
    db.prepare(`UPDATE zones SET name=?, color=?, notes=? WHERE id=? AND restaurant_id=1`).run(name.trim(), color || '#1976d2', notes || null, parseInt(req.params.id, 10));
    res.json({ success: true });
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Nome duplicato.' });
    console.error(e); res.status(500).json({ error: 'Errore.' });
  }
});
app.delete('/api/zones/:id', requireRole(['admin']), (req, res) => {
  try {
    db.prepare('DELETE FROM zones WHERE id = ? AND restaurant_id = 1').run(parseInt(req.params.id, 10));
    res.json({ success: true });
  } catch (e) {
    if (e.code && e.code.startsWith('SQLITE_CONSTRAINT')) return res.status(409).json({ error: 'Zona in uso.' });
    console.error(e); res.status(500).json({ error: 'Errore.' });
  }
});

// Aggiorna zona + coordinate di un cliente
app.patch('/api/customers/:id/location', requireRole(['admin','cassa']), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { zone_id, latitude, longitude } = req.body;
  const zid = zone_id ? parseInt(zone_id, 10) : null;
  const lat = (latitude === null || latitude === undefined || latitude === '') ? null : Number(latitude);
  const lng = (longitude === null || longitude === undefined || longitude === '') ? null : Number(longitude);
  if (lat !== null && (isNaN(lat) || lat < -90 || lat > 90)) return res.status(400).json({ error: 'Latitudine non valida.' });
  if (lng !== null && (isNaN(lng) || lng < -180 || lng > 180)) return res.status(400).json({ error: 'Longitudine non valida.' });
  const ex = db.prepare('SELECT id FROM customers WHERE id = ? AND restaurant_id = 1').get(id);
  if (!ex) return res.status(404).json({ error: 'Cliente non trovato.' });
  db.prepare('UPDATE customers SET zone_id=?, latitude=?, longitude=? WHERE id=?').run(zid, lat, lng, id);
  res.json({ success: true });
});

// ==== PUSH NOTIFICATIONS ====
app.get('/api/push/public-key', (req, res) => {
  try { const keys = getVapidKeys(); res.json({ publicKey: keys.publicKey }); }
  catch (e) { console.error(e); res.status(500).json({ error: 'Errore generazione chiave.' }); }
});

app.post('/api/push/subscribe', (req, res) => {
  try {
    const sub = req.body.subscription || req.body;
    if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
      return res.status(400).json({ error: 'Subscription non valida.' });
    }
    const userId = req.session.userId;
    const role = req.session.role;
    const ua = (req.headers['user-agent'] || '').slice(0, 200);
    const existing = db.prepare('SELECT id FROM push_subscriptions WHERE restaurant_id = 1 AND endpoint = ?').get(sub.endpoint);
    if (existing) {
      db.prepare('UPDATE push_subscriptions SET user_id = ?, role = ?, p256dh = ?, auth = ?, user_agent = ? WHERE id = ?').run(userId, role, sub.keys.p256dh, sub.keys.auth, ua, existing.id);
      return res.json({ success: true, updated: true });
    }
    db.prepare('INSERT INTO push_subscriptions (restaurant_id, user_id, role, endpoint, p256dh, auth, user_agent) VALUES (1, ?, ?, ?, ?, ?, ?)').run(userId, role, sub.endpoint, sub.keys.p256dh, sub.keys.auth, ua);
    res.status(201).json({ success: true, created: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Errore sottoscrizione.' }); }
});

app.post('/api/push/unsubscribe', (req, res) => {
  try {
    const endpoint = (req.body && req.body.endpoint) || '';
    if (!endpoint) return res.status(400).json({ error: 'endpoint obbligatorio.' });
    db.prepare('DELETE FROM push_subscriptions WHERE restaurant_id = 1 AND endpoint = ?').run(endpoint);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: 'Errore.' }); }
});

app.post('/api/push/test', requireRole(['admin','cucina']), async (req, res) => {
  try {
    await sendPushToRole(req.session.role, { title: '🍕 Test notifiche', body: 'Se vedi questo messaggio, le notifiche funzionano!', url: '/kitchen.html', tag: 'test-' + Date.now() });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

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
    const rows = db.prepare(`SELECT substr(o.scheduled_for, 12, 5) AS slot_time, SUM(oi.quantity * CASE oi.size WHEN 'maxi' THEN 2 WHEN 'teglia' THEN 3 ELSE 1 END) AS pizza_count FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN menu_items mi ON mi.id = oi.menu_item_id LEFT JOIN categories c ON c.id = mi.category_id WHERE o.restaurant_id = 1 AND o.status != 'annullato' AND substr(o.scheduled_for, 1, 10) = ? AND (c.name IS NULL OR LOWER(c.name) LIKE '%pizz%') GROUP BY o.scheduled_for`).all(date);
    const occupiedMap = {}; for (const r of rows) occupiedMap[r.slot_time] = r.pizza_count;
    const [oh, om] = openTime.split(':').map(Number); const [ch, cm] = closeTime.split(':').map(Number);
    const startM = oh * 60 + om; const endM = ch * 60 + cm;
    const slots = [];
    for (let m = startM; m < endM; m += interval) {
      const hh = String(Math.floor(m / 60)).padStart(2, '0');
      const mm = String(m % 60).padStart(2, '0');
      const timeStr = `${hh}:${mm}`;
      const occupied = occupiedMap[timeStr] || 0;
      const slotCapacity = getCapacityForSlot(date, timeStr, capacity);
      const available = Math.max(0, slotCapacity - occupied);
      const overflow = occupied > slotCapacity;
      const percentFree = slotCapacity > 0 ? (available / slotCapacity) * 100 : 0;
      let color = 'green';
      if (overflow) color = 'red';
      else if (percentFree <= 10) color = 'red';
      else if (percentFree < 50) color = 'yellow';
      slots.push({ time: timeStr, occupied, capacity: slotCapacity, available, overflow, percent_free: Math.round(percentFree), color, scheduled_for: `${date} ${timeStr}` });
    }
    // Prossimo slot disponibile per ciascuno slot (per suggerimenti lato frontend)
    for (let i = 0; i < slots.length; i++) {
      slots[i].suggested_slot = null;
      if (slots[i].available > 0) continue;
      for (let j = i + 1; j < slots.length; j++) {
        if (slots[j].available > 0) { slots[i].suggested_slot = slots[j].time; break; }
      }
    }
    res.json({ date, capacity, interval, opening_time: openTime, closing_time: closeTime, slots });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Errore slot.' }); }
});

// ==== CAPACITY STATUS ====
// Restituisce stato di carico per ogni fascia + suggerimento per un dato numero di pizze
app.get('/api/capacity/status', requireRole(['admin','cassa']), (req, res) => {
  try {
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    const pizzeNeed = Math.max(0, parseInt(req.query.pizze, 10) || 0);
    const s = db.prepare(`SELECT key, value FROM settings WHERE restaurant_id = 1`).all();
    const settings = {}; for (const r of s) settings[r.key] = r.value;
    const capacity = parseInt(settings.slot_capacity) || 10;
    const interval = parseInt(settings.slot_interval_minutes) || 15;
    const openTime = settings.opening_time || '18:00';
    const closeTime = settings.closing_time || '23:30';
    const rows = db.prepare(`SELECT substr(o.scheduled_for, 12, 5) AS slot_time, SUM(oi.quantity * CASE oi.size WHEN 'maxi' THEN 2 WHEN 'teglia' THEN 3 ELSE 1 END) AS pizza_count FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN menu_items mi ON mi.id = oi.menu_item_id LEFT JOIN categories c ON c.id = mi.category_id WHERE o.restaurant_id = 1 AND o.status != 'annullato' AND substr(o.scheduled_for, 1, 10) = ? AND (c.name IS NULL OR LOWER(c.name) LIKE '%pizz%') GROUP BY o.scheduled_for`).all(date);
    const occupiedMap = {}; for (const r of rows) occupiedMap[r.slot_time] = r.pizza_count;
    const [oh, om] = openTime.split(':').map(Number); const [ch, cm] = closeTime.split(':').map(Number);
    const startM = oh * 60 + om; const endM = ch * 60 + cm;
    const slots = [];
    for (let m = startM; m < endM; m += interval) {
      const hh = String(Math.floor(m / 60)).padStart(2, '0');
      const mm = String(m % 60).padStart(2, '0');
      const timeStr = `${hh}:${mm}`;
      const occupied = occupiedMap[timeStr] || 0;
      const slotCapacity = getCapacityForSlot(date, timeStr, capacity);
      const available = Math.max(0, slotCapacity - occupied);
      slots.push({ time: timeStr, occupied, capacity: slotCapacity, available, overflow: occupied > slotCapacity, can_fit_need: pizzeNeed > 0 && available >= pizzeNeed, would_overflow_with_need: pizzeNeed > 0 && occupied + pizzeNeed > slotCapacity });
    }
    const firstFit = pizzeNeed > 0 ? slots.find(sl => sl.can_fit_need) : null;
    res.json({ date, pizze_need: pizzeNeed, slots, suggested_slot: firstFit ? firstFit.time : null });
  } catch (err) { logError('GET /api/capacity/status', err); res.status(500).json({ error: err.message }); }
});

// ==== GEO PROXY (Photon — OSM, gratis, no signup) ====
const PHOTON_URL = process.env.PHOTON_URL || 'https://photon.komoot.io';
const NOMINATIM_URL = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org';
const GEO_UA = 'PizzaPlanetGestionale/1.0 (https://pizzaplanet-belpasso.fly.dev)';

async function geoFetch(url, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs || 4000);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': GEO_UA,
        'Accept': 'application/json',
        'Accept-Language': 'it'
      }
    });
  } finally { clearTimeout(timeout); }
}

app.get('/api/geo/search', async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    if (!q || q.length < 3) return res.json({ results: [] });
    const limit = Math.min(10, Math.max(1, parseInt(req.query.limit, 10) || 6));

    // 1. Prova Photon (con User-Agent)
    let photonStatus = null;
    try {
      const r = await geoFetch(PHOTON_URL + '/api/?q=' + encodeURIComponent(q) + '&limit=' + limit + '&lang=it', 4000);
      photonStatus = r.status;
      if (r.ok) {
        const data = await r.json();
        const results = (data.features || []).map(f => {
          const prop = f.properties || {};
          const coords = f.geometry && f.geometry.coordinates ? f.geometry.coordinates : null;
          const parts = [];
          if (prop.street) parts.push(prop.housenumber ? prop.housenumber + ' ' + prop.street : prop.street);
          if (prop.name && prop.name !== prop.street) parts.push(prop.name);
          if (prop.city) parts.push(prop.city);
          if (prop.postcode) parts.push(prop.postcode);
          const label = parts.join(', ') || prop.name || '';
          return { label, name: prop.name || '', street: prop.street || '', city: prop.city || '', postcode: prop.postcode || '', lat: coords ? coords[1] : null, lng: coords ? coords[0] : null };
        }).filter(x => x.lat !== null && x.lng !== null && x.label);
        if (results.length > 0) return res.json({ results, source: 'photon' });
      } else {
        const body = await r.text().catch(() => '');
        console.error('[geo] Photon status=' + r.status + ' body=' + body.slice(0, 200));
      }
    } catch (e) {
      console.error('[geo] Photon errore:', e.name || e.message);
    }

    // 2. Fallback: Nominatim (OSM)
    try {
      const r2 = await geoFetch(NOMINATIM_URL + '/search?format=jsonv2&addressdetails=1&limit=' + limit + '&accept-language=it&q=' + encodeURIComponent(q), 5000);
      if (r2.ok) {
        const arr = await r2.json();
        const results = (arr || []).map(x => ({
          label: x.display_name || x.name || '',
          name: x.name || '',
          street: (x.address && (x.address.road || '')) || '',
          city: (x.address && (x.address.city || x.address.town || x.address.village || '')) || '',
          postcode: (x.address && x.address.postcode) || '',
          lat: parseFloat(x.lat),
          lng: parseFloat(x.lon)
        })).filter(x => !isNaN(x.lat) && !isNaN(x.lng) && x.label);
        return res.json({ results, source: 'nominatim' });
      } else {
        const body = await r2.text().catch(() => '');
        console.error('[geo] Nominatim status=' + r2.status + ' body=' + body.slice(0, 200));
      }
    } catch (e) {
      console.error('[geo] Nominatim errore:', e.name || e.message);
    }

    res.status(502).json({ error: 'Servizio indirizzi non disponibile (Photon ' + (photonStatus || 'timeout') + '). Riprova tra poco.' });
  } catch (err) {
    if (err.name === 'AbortError') return res.status(504).json({ error: 'Timeout ricerca indirizzo.' });
    logError('GET /api/geo/search', err);
    res.status(500).json({ error: 'Errore ricerca indirizzo.' });
  }
});

app.get('/api/orders/suggest-slot', requireRole(['admin','cassa']), (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    if (isNaN(lat) || isNaN(lng)) return res.status(400).json({ error: 'lat/lng non validi.' });
    const date = req.query.date || new Date().toISOString().slice(0,10);
    const radius = Math.min(5000, Math.max(200, parseInt(req.query.radius, 10) || 1500));
    const s = db.prepare('SELECT key, value FROM settings WHERE restaurant_id = 1').all();
    const settings = {}; for (const r of s) settings[r.key] = r.value;
    const capacity = parseInt(settings.slot_capacity) || 10;
    const interval = parseInt(settings.slot_interval_minutes) || 15;
    const openTime = settings.opening_time || '18:00';
    const closeTime = settings.closing_time || '23:30';
    const rows = db.prepare("SELECT o.id, o.scheduled_for, o.delivery_lat, o.delivery_lng FROM orders o WHERE o.restaurant_id = 1 AND o.order_type = 'consegna' AND o.status != 'annullato' AND substr(o.scheduled_for, 1, 10) = ? AND o.delivery_lat IS NOT NULL AND o.delivery_lng IS NOT NULL").all(date);
    const occRows = db.prepare("SELECT substr(o.scheduled_for, 12, 5) AS slot_time, SUM(oi.quantity * CASE oi.size WHEN 'maxi' THEN 2 WHEN 'teglia' THEN 3 ELSE 1 END) AS pizza_count FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN menu_items mi ON mi.id = oi.menu_item_id LEFT JOIN categories c ON c.id = mi.category_id WHERE o.restaurant_id = 1 AND o.status != 'annullato' AND substr(o.scheduled_for, 1, 10) = ? AND (c.name IS NULL OR LOWER(c.name) LIKE '%pizz%') GROUP BY o.scheduled_for").all(date);
    const occupiedMap = {}; for (const r of occRows) occupiedMap[r.slot_time] = r.pizza_count;
    const haversine = (lat1, lng1, lat2, lng2) => { const R = 6371000; const dLat = (lat2-lat1)*Math.PI/180; const dLng = (lng2-lng1)*Math.PI/180; const a1 = lat1*Math.PI/180, a2 = lat2*Math.PI/180; const a = Math.sin(dLat/2)**2 + Math.cos(a1)*Math.cos(a2)*Math.sin(dLng/2)**2; return 2*R*Math.asin(Math.sqrt(a)); };
    const [oh, om] = openTime.split(':').map(Number); const [ch, cm] = closeTime.split(':').map(Number);
    const startM = oh * 60 + om; const endM = ch * 60 + cm;
    const now = new Date(); const nowM = now.getHours() * 60 + now.getMinutes();
    const isToday = date === new Date().toISOString().slice(0, 10);
    const candidates = [];
    for (let m = startM; m < endM; m += interval) {
      const hh = String(Math.floor(m / 60)).padStart(2, '0');
      const mm = String(m % 60).padStart(2, '0');
      const timeStr = hh + ':' + mm;
      if (isToday && m < nowM) continue;
      const occupied = occupiedMap[timeStr] || 0;
      const slotCap = getCapacityForSlot(date, timeStr, capacity);
      const available = Math.max(0, slotCap - occupied);
      if (available <= 0) continue;
      const slotOrders = rows.filter(r => r.scheduled_for.substring(11, 16) === timeStr);
      let nearbyCount = 0; let sumDist = 0;
      for (const r of slotOrders) {
        const d = haversine(lat, lng, r.delivery_lat, r.delivery_lng);
        if (d <= radius) { nearbyCount++; sumDist += d; }
      }
      if (nearbyCount > 0) {
        const avgDist = Math.round(sumDist / nearbyCount);
        candidates.push({ slot: timeStr, nearby_count: nearbyCount, avg_distance_m: avgDist, available, capacity: slotCap, occupied, score: nearbyCount * 10000 - avgDist });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0] || null;
    console.log('[suggest-slot] date=' + date + ' radius=' + radius + ' rows=' + rows.length + ' candidates=' + candidates.length + ' isToday=' + isToday + ' nowM=' + nowM + ' best=' + (best ? best.slot : 'none'));
    res.json({
      date, radius_m: radius,
      suggested_slot: best ? best.slot : null,
      suggested_count: best ? best.nearby_count : 0,
      suggested_avg_distance_m: best ? best.avg_distance_m : null,
      candidates: candidates.slice(0, 5)
    });
  } catch (err) { logError('GET /api/orders/suggest-slot', err); res.status(500).json({ error: err.message }); }
});

app.get('/api/orders/nearby-coords', requireRole(['admin','cassa']), (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    if (isNaN(lat) || isNaN(lng)) return res.status(400).json({ error: 'lat/lng non validi.' });
    const date = req.query.date || new Date().toISOString().slice(0,10);
    const slot = req.query.slot || null;
    const radius = Math.min(5000, Math.max(100, parseInt(req.query.radius, 10) || 800));
    let sql = "SELECT o.id, o.scheduled_for, o.delivery_address, o.delivery_lat, o.delivery_lng, o.status, c.name AS customer_name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.restaurant_id = 1 AND o.order_type = 'consegna' AND o.status != 'annullato' AND substr(o.scheduled_for, 1, 10) = ? AND o.delivery_lat IS NOT NULL AND o.delivery_lng IS NOT NULL";
    const params = [date];
    if (slot) { sql += ' AND substr(o.scheduled_for, 12, 5) = ?'; params.push(slot); }
    const rows = db.prepare(sql).all(...params);
    const haversine = (lat1, lng1, lat2, lng2) => { const R = 6371000; const dLat = (lat2-lat1)*Math.PI/180; const dLng = (lng2-lng1)*Math.PI/180; const a1 = lat1*Math.PI/180, a2 = lat2*Math.PI/180; const a = Math.sin(dLat/2)**2 + Math.cos(a1)*Math.cos(a2)*Math.sin(dLng/2)**2; return 2*R*Math.asin(Math.sqrt(a)); };
    const nearby = [];
    for (const r of rows) {
      const d = haversine(lat, lng, r.delivery_lat, r.delivery_lng);
      if (d <= radius) nearby.push({ id: r.id, customer: r.customer_name, address: r.delivery_address, slot: r.scheduled_for.substring(11,16), status: r.status, distance_m: Math.round(d) });
    }
    nearby.sort((a, b) => a.distance_m - b.distance_m);
    res.json({ date, slot, radius_m: radius, count: nearby.length, orders: nearby });
  } catch (err) { logError('GET /api/orders/nearby-coords', err); res.status(500).json({ error: err.message }); }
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

app.get('/api/menu', (req, res) => { const includeArchived = req.query.include_archived === '1'; const items = db.prepare(`SELECT m.*, c.name AS category_name FROM menu_items m LEFT JOIN categories c ON c.id = m.category_id WHERE m.restaurant_id = 1 AND (? OR m.is_archived = 0) ORDER BY c.sort_order ASC, m.name ASC`).all(includeArchived ? 1 : 0); const getSizes = db.prepare(`SELECT size, price_cents, is_available FROM menu_item_sizes WHERE menu_item_id = ? ORDER BY CASE size WHEN 'baby' THEN 1 WHEN 'normale' THEN 2 WHEN 'maxi' THEN 3 WHEN 'teglia' THEN 4 END`); for (const it of items) it.sizes = getSizes.all(it.id); res.json(items); });
app.post('/api/menu', requireRole(['admin']), (req, res) => { const i = db.prepare(`INSERT INTO menu_items (name, description, price_cents, category_id, restaurant_id) VALUES (?, ?, ?, ?, 1)`).run(req.body.name.trim(), req.body.description || null, Math.round(req.body.price_cents), req.body.category_id || null); res.status(201).json(db.prepare('SELECT * FROM menu_items WHERE id = ?').get(i.lastInsertRowid)); });
app.put('/api/menu/:id', requireRole(['admin']), (req, res) => { db.prepare(`UPDATE menu_items SET name = ?, description = ?, price_cents = ?, category_id = ? WHERE id = ?`).run(req.body.name.trim(), req.body.description || null, Math.round(req.body.price_cents), req.body.category_id || null, parseInt(req.params.id, 10)); res.json({ success: true }); });
app.put('/api/menu/:id/sizes', requireRole(['admin']), (req, res) => { const id = parseInt(req.params.id, 10); const sizes = req.body.sizes; if (!sizes || typeof sizes !== 'object') return res.status(400).json({ error: 'sizes obbligatorio.' }); const valid = ['baby', 'normale', 'maxi', 'teglia']; try { db.transaction(() => { for (const size of valid) { if (sizes[size] === undefined) continue; const price = Math.round(sizes[size]); if (isNaN(price) || price < 0) throw new Error('Prezzo non valido per ' + size); const ex = db.prepare('SELECT id FROM menu_item_sizes WHERE menu_item_id = ? AND size = ?').get(id, size); if (ex) db.prepare('UPDATE menu_item_sizes SET price_cents = ? WHERE id = ?').run(price, ex.id); else db.prepare('INSERT INTO menu_item_sizes (restaurant_id, menu_item_id, size, price_cents) VALUES (1, ?, ?, ?)').run(id, size, price); } })(); res.json({ success: true }); } catch (e) { res.status(400).json({ error: e.message }); } });
app.patch('/api/menu/:id/availability', requireRole(['admin']), (req, res) => { db.prepare(`UPDATE menu_items SET is_available = ? WHERE id = ?`).run(req.body.is_available ? 1 : 0, parseInt(req.params.id, 10)); res.json({ success: true }); });
app.delete('/api/menu/:id', requireRole(['admin']), (req, res) => {
  const id = parseInt(req.params.id, 10);
  try {
    const activeCount = db.prepare(`SELECT COUNT(*) c FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.menu_item_id = ? AND o.status IN ('nuovo','in_preparazione','pronto','in_consegna')`).get(id).c;
    if (activeCount > 0) {
      return res.status(409).json({ error: `Questo piatto è in ${activeCount} ordini in corso. Completa o annulla quegli ordini prima di rimuoverlo.` });
    }
    const totalOrders = db.prepare(`SELECT COUNT(*) c FROM order_items WHERE menu_item_id = ?`).get(id).c;
    if (totalOrders > 0) {
      db.prepare(`UPDATE menu_items SET is_archived = 1, is_available = 0 WHERE id = ?`).run(id);
      return res.json({ success: true, archived: true, message: 'Piatto archiviato: rimosso dal menù ma resta nello storico ordini.' });
    }
    db.prepare(`DELETE FROM menu_items WHERE id = ?`).run(id);
    res.json({ success: true, deleted: true });
  } catch(e) {
    console.error('DELETE menu error:', e);
    res.status(500).json({ error: 'Errore rimozione piatto.' });
  }
});

app.get('/api/ingredients', (req, res) => { res.json(db.prepare(`SELECT * FROM ingredients WHERE restaurant_id = 1 ORDER BY name`).all()); });
app.post('/api/ingredients', requireRole(['admin']), (req, res) => { const yp = Math.round(req.body.yield_percent); const y = (yp >= 1 && yp <= 100) ? yp : 100; const pt = Math.max(1, Math.min(9999, Math.round(req.body.prep_time_min) || 1)); const pc = Math.max(1, Math.min(5, Math.round(req.body.prep_complexity) || 1)); const i = db.prepare(`INSERT INTO ingredients (restaurant_id, name, unit, cost_per_unit_cents, low_stock_threshold, yield_percent, prep_time_min, prep_complexity) VALUES (1, ?, ?, ?, ?, ?, ?, ?)`).run(req.body.name.trim(), req.body.unit || 'g', Math.round(req.body.cost_per_unit_cents), Math.round(req.body.low_stock_threshold) || 1000, y, pt, pc); res.status(201).json(db.prepare('SELECT * FROM ingredients WHERE id = ?').get(i.lastInsertRowid)); });
app.put('/api/ingredients/:id', requireRole(['admin']), (req, res) => { const yp = Math.round(req.body.yield_percent); const y = (yp >= 1 && yp <= 100) ? yp : 100; const pt = Math.max(1, Math.min(9999, Math.round(req.body.prep_time_min) || 1)); const pc = Math.max(1, Math.min(5, Math.round(req.body.prep_complexity) || 1)); db.prepare(`UPDATE ingredients SET name = ?, unit = ?, cost_per_unit_cents = ?, low_stock_threshold = ?, yield_percent = ?, prep_time_min = ?, prep_complexity = ? WHERE id = ?`).run(req.body.name.trim(), req.body.unit, Math.round(req.body.cost_per_unit_cents), Math.round(req.body.low_stock_threshold) || 1000, y, pt, pc, parseInt(req.params.id, 10)); res.json({ success: true }); });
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

// Whitelist order_type — usata in POST /api/orders. Non rimuovere.
const TIPI_VALIDI = ['asporto', 'consegna', 'al_tavolo'];

app.post('/api/orders', requireRole(['admin', 'cassa']), (req, res) => {
  try {
    const { customer_id, order_type, delivery_address, notes, items, scheduled_for } = req.body;
    if (!TIPI_VALIDI.includes(order_type) || !Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'Dati non validi.' });
    if (!scheduled_for) return res.status(400).json({ error: 'Orario (scheduled_for) obbligatorio.' });
    const getMenuItem = db.prepare(`SELECT id, name, price_cents, is_available FROM menu_items WHERE id = ?`);
    const getSize = db.prepare(`SELECT price_cents, is_available FROM menu_item_sizes WHERE menu_item_id = ? AND size = ?`);
    let total_cents = 0; const righePronte = [];
    for (const it of items) {
      const piatto = getMenuItem.get(it.menu_item_id);
      if (!piatto || !piatto.is_available) return res.status(400).json({ error: `Piatto non disponibile.` });
      const size = it.size || 'normale';
      const sizeRow = getSize.get(it.menu_item_id, size);
      if (!sizeRow || !sizeRow.is_available) return res.status(400).json({ error: `Formato ${size} non disponibile per ${piatto.name}.` });
      let prezzoA_full = sizeRow.price_cents;
      let prezzoB_full = null;
      let secondPiatto = null;
      if (it.second_menu_item_id) {
        secondPiatto = getMenuItem.get(it.second_menu_item_id);
        if (!secondPiatto || !secondPiatto.is_available) return res.status(400).json({ error: `Seconda metà non disponibile.` });
        const sizeRowB = getSize.get(it.second_menu_item_id, size);
        if (!sizeRowB || !sizeRowB.is_available) return res.status(400).json({ error: `Formato ${size} non disponibile per ${secondPiatto.name}.` });
        prezzoB_full = sizeRowB.price_cents;
      }
      // Applica modifiers al prezzo pieno della pizza su cui insistono
      const modifiers = [];
      if (Array.isArray(it.modifiers)) {
        for (const mod of it.modifiers) {
          const ing = db.prepare('SELECT id FROM ingredients WHERE id = ?').get(mod.ingredient_id);
          if (!ing) continue;
          const half = ['first','second'].includes(mod.half) ? mod.half : 'whole';
          const adjustment = mod.action === 'add' ? (Math.round(mod.price_adjustment_cents) || 0) : 0;
          if (mod.action === 'add') {
            if (half === 'first') prezzoA_full += adjustment;
            else if (half === 'second' && prezzoB_full !== null) prezzoB_full += adjustment;
            else if (half === 'whole') {
              // whole su pizza intera: applica diretto. whole su half+half: applica a entrambe (raddoppia il prezzo dell'aggiunta)
              prezzoA_full += adjustment;
              if (prezzoB_full !== null) prezzoB_full += adjustment;
            }
          }
          modifiers.push({ ingredient_id: mod.ingredient_id, action: mod.action, price_adjustment_cents: adjustment, half });
        }
      }
      // Prezzo finale: media ceil se half, altrimenti pieno
      let prezzoUnitario;
      if (secondPiatto) {
        prezzoUnitario = roundUp50((prezzoA_full + prezzoB_full) / 2);
      } else {
        prezzoUnitario = roundUp50(prezzoA_full);
      }
      total_cents += prezzoUnitario * it.quantity;
      righePronte.push({ menu_item_id: piatto.id, second_menu_item_id: secondPiatto ? secondPiatto.id : null, size, quantity: it.quantity, unit_price_cents: prezzoUnitario, notes: it.notes || null, modifiers });
    }
    const orderId = db.transaction(() => {
      // Eredita zona e coordinate dal cliente se non specificate
      let finalZone = null, finalLat = null, finalLng = null;
      if (customer_id) {
        const cust = db.prepare('SELECT zone_id, latitude, longitude FROM customers WHERE id = ?').get(customer_id);
        if (cust) { finalZone = cust.zone_id; finalLat = cust.latitude; finalLng = cust.longitude; }
      }
      // Override da autocomplete indirizzo
      if (req.body.delivery_lat != null && req.body.delivery_lng != null) {
        const blat = parseFloat(req.body.delivery_lat);
        const blng = parseFloat(req.body.delivery_lng);
        if (!isNaN(blat) && !isNaN(blng)) { finalLat = blat; finalLng = blng; }
      }
      const info = db.prepare(`INSERT INTO orders (restaurant_id, customer_id, order_type, status, total_cents, delivery_address, notes, scheduled_for, zone_id, delivery_lat, delivery_lng) VALUES (1, ?, ?, 'nuovo', ?, ?, ?, ?, ?, ?, ?)`).run(customer_id || null, order_type, total_cents, delivery_address || null, notes || null, scheduled_for, finalZone, finalLat, finalLng);
      const insertItem = db.prepare(`INSERT INTO order_items (restaurant_id, order_id, menu_item_id, second_menu_item_id, quantity, unit_price_cents, notes, size) VALUES (1, ?, ?, ?, ?, ?, ?, ?)`);
      const insertModifier = db.prepare(`INSERT INTO order_item_modifiers (restaurant_id, order_item_id, ingredient_id, action, price_adjustment_cents, half) VALUES (1, ?, ?, ?, ?, ?)`);
      const getRecipe = db.prepare(`SELECT ingredient_id, quantity FROM recipe_items WHERE menu_item_id = ?`);
      const updateStock = db.prepare(`UPDATE ingredients SET stock_quantity = MAX(0, stock_quantity - ?) WHERE id = ?`);
      for (const r of righePronte) {
        const itemInfo = insertItem.run(info.lastInsertRowid, r.menu_item_id, r.second_menu_item_id, r.quantity, r.unit_price_cents, r.notes, r.size);
        for (const mod of r.modifiers) insertModifier.run(itemInfo.lastInsertRowid, mod.ingredient_id, mod.action, mod.price_adjustment_cents, mod.half || 'whole');
        // Stock: se metà e metà, deduco metà della ricetta per ogni metà
        const recipes = [];
        recipes.push({ menuItemId: r.menu_item_id, multiplier: r.second_menu_item_id ? 0.5 : 1 });
        if (r.second_menu_item_id) recipes.push({ menuItemId: r.second_menu_item_id, multiplier: 0.5 });
        for (const rec of recipes) {
          const recipe = getRecipe.all(rec.menuItemId);
          for (const ing of recipe) {
            const ingRow = db.prepare('SELECT yield_percent FROM ingredients WHERE id = ?').get(ing.ingredient_id);
            const yp = (ingRow && ingRow.yield_percent) || 100;
            const ratio = 100 / yp;
            let deductQty = ing.quantity * ratio * r.quantity * rec.multiplier;
            // Modifiers applicabili a questa metà
            const halfKey = rec.multiplier === 1 ? 'whole' : (rec.menuItemId === r.menu_item_id ? 'first' : 'second');
            const modsForIng = r.modifiers.filter(m => m.ingredient_id === ing.ingredient_id && (m.half === halfKey || m.half === 'whole'));
            for (const m of modsForIng) {
              if (m.action === 'add') deductQty += 50 * ratio * r.quantity * rec.multiplier;
              if (m.action === 'remove') deductQty -= ing.quantity * ratio * r.quantity * rec.multiplier;
            }
            if (deductQty > 0) updateStock.run(Math.round(deductQty), ing.ingredient_id);
          }
        }
      }
      return info.lastInsertRowid;
    })();
    res.status(201).json(getOrderDetails(orderId));
    // Push asincrono a cucina e admin (non blocca la risposta)
    const pushPayload = { title: '🍕 Nuovo ordine #' + orderId, body: (req.session.name || 'Cassa') + ' - ' + (order_type === 'consegna' ? '🛵 Consegna' : order_type === 'asporto' ? '🏃 Asporto' : '🍽️ Tavolo') + ' · ' + items.length + ' articoli', url: '/kitchen.html', tag: 'order-' + orderId };
    sendPushToRole('cucina', pushPayload).catch(() => {});
    sendPushToRole('admin', pushPayload).catch(() => {});
  } catch (err) { logError('POST /api/orders', err, req.body); res.status(500).json({ error: 'Errore ordine.' }); }
});

app.get('/api/orders', (req, res) => { const status = req.query.status || null; const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200); const ordini = db.prepare(`SELECT o.*, c.name AS customer_name, d.name AS driver_name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN drivers d ON d.id = o.driver_id WHERE o.restaurant_id = 1 AND (? IS NULL OR o.status = ?) ORDER BY o.created_at DESC LIMIT ?`).all(status, status, limit); for (const o of ordini) o.items = db.prepare(`SELECT oi.*, mi.name AS menu_item_name FROM order_items oi JOIN menu_items mi ON mi.id = oi.menu_item_id WHERE oi.order_id = ?`).all(o.id); res.json(ordini); });
app.get('/api/orders/:id', (req, res) => { const ordine = getOrderDetails(parseInt(req.params.id, 10)); if (!ordine) return res.status(404).json({ error: 'Non trovato.' }); res.json(ordine); });
app.patch('/api/orders/:id/status', (req, res) => {
  const STATI_VALIDI = ['nuovo','in_preparazione','pronto','in_consegna','completato','annullato'];
  if (!STATI_VALIDI.includes(req.body.status)) return res.status(400).json({ error: 'Stato non valido.' });
  db.prepare(`UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(req.body.status, parseInt(req.params.id, 10));
  res.json({ success: true });
});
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
    const getIngredientCost = db.prepare(`SELECT cost_per_unit_cents, yield_percent FROM ingredients WHERE id = ?`);
    const getModifiers = db.prepare(`SELECT ingredient_id, action FROM order_item_modifiers WHERE order_item_id = ?`);
    for (const order of orders) {
      totalRevenue += order.total_cents;
      const items = getOrderItems.all(order.id);
      for (const item of items) {
        const recipe = getRecipe.all(item.menu_item_id);
        const modifiers = getModifiers.all(item.id);
        for (const ing of recipe) {
          const ingredientData = getIngredientCost.get(ing.ingredient_id); if (!ingredientData) continue;
          const yp = ingredientData.yield_percent || 100;
          const ratio = 100 / yp;
          let costForThisItem = (ing.quantity / 1000) * ingredientData.cost_per_unit_cents * ratio;
          const modForIng = modifiers.find(m => m.ingredient_id === ing.ingredient_id);
          if (modForIng) { if (modForIng.action === 'remove') costForThisItem = 0; else if (modForIng.action === 'add') costForThisItem += (50 / 1000) * ingredientData.cost_per_unit_cents * ratio; }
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
app.get('/api/reports/ingredients', requireRole(['admin']), (req, res) => {
  try {
    const days = Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30));
    const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const ingRows = db.prepare('SELECT id, name, unit, stock_quantity, low_stock_threshold, cost_per_unit_cents FROM ingredients WHERE restaurant_id = 1 ORDER BY name').all();
    const speseStmt = db.prepare(`SELECT SUM(ii.imponibile_cents) AS spesa_cents, COUNT(DISTINCT ii.invoice_id) AS num_fatture FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE ii.restaurant_id = 1 AND ii.ingredient_id = ? AND date(i.invoice_date) >= ?`);
    const consumoFirstStmt = db.prepare(`SELECT COALESCE(SUM(ri.quantity * oi.quantity * CASE WHEN oi.second_menu_item_id IS NOT NULL THEN 0.5 ELSE 1 END), 0) AS consumo FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN recipe_items ri ON ri.menu_item_id = oi.menu_item_id WHERE o.restaurant_id = 1 AND o.status != 'annullato' AND date(o.created_at) >= ? AND ri.ingredient_id = ?`);
    const consumoSecondStmt = db.prepare(`SELECT COALESCE(SUM(ri.quantity * oi.quantity * 0.5), 0) AS consumo FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN recipe_items ri ON ri.menu_item_id = oi.second_menu_item_id WHERE o.restaurant_id = 1 AND o.status != 'annullato' AND date(o.created_at) >= ? AND oi.second_menu_item_id IS NOT NULL AND ri.ingredient_id = ?`);
    const rows = [];
    for (const ing of ingRows) {
      const spese = speseStmt.get(ing.id, since) || { spesa_cents: 0, num_fatture: 0 };
      const consumoFirst = consumoFirstStmt.get(since, ing.id).consumo;
      const consumoSecond = consumoSecondStmt.get(since, ing.id).consumo;
      const consumoTotal = consumoFirst + consumoSecond;
      const isWeight = (ing.unit === 'g' || ing.unit === 'ml');
      const valueStockCents = isWeight ? Math.round((ing.stock_quantity / 1000) * ing.cost_per_unit_cents) : Math.round(ing.stock_quantity * ing.cost_per_unit_cents);
      const consumoValoreCents = isWeight ? Math.round((consumoTotal / 1000) * ing.cost_per_unit_cents) : Math.round(consumoTotal * ing.cost_per_unit_cents);
      const spesaCents = spese.spesa_cents || 0;
      let bilancio = 'nessuno', ratio = null;
      if (spesaCents > 0 && consumoValoreCents > 0) {
        ratio = spesaCents / consumoValoreCents;
        if (ratio > 1.3) bilancio = 'accumulo';
        else if (ratio < 0.7) bilancio = 'esaurimento';
        else bilancio = 'equilibrato';
      } else if (spesaCents > 0) bilancio = 'solo_acquisti';
      else if (consumoValoreCents > 0) bilancio = 'solo_consumo';
      rows.push({
        id: ing.id, name: ing.name, unit: ing.unit,
        stock: ing.stock_quantity, soglia: ing.low_stock_threshold,
        sotto_scorta: ing.stock_quantity < ing.low_stock_threshold,
        cost_per_unit_cents: ing.cost_per_unit_cents,
        value_stock_cents: valueStockCents,
        spesa_cents: spesaCents, num_fatture: spese.num_fatture || 0,
        consumo: Math.round(consumoTotal), consumo_valore_cents: consumoValoreCents,
        bilancio, ratio: ratio !== null ? Math.round(ratio * 100) / 100 : null
      });
    }
    rows.sort((a, b) => { if (a.sotto_scorta !== b.sotto_scorta) return b.sotto_scorta - a.sotto_scorta; return b.spesa_cents - a.spesa_cents; });
    const totals = {
      spesa_totale_cents: rows.reduce((s, r) => s + r.spesa_cents, 0),
      consumo_totale_valore_cents: rows.reduce((s, r) => s + r.consumo_valore_cents, 0),
      valore_stock_totale_cents: rows.reduce((s, r) => s + r.value_stock_cents, 0),
      n_sotto_scorta: rows.filter(r => r.sotto_scorta).length,
      n_accumulo: rows.filter(r => r.bilancio === 'accumulo').length,
      n_esaurimento: rows.filter(r => r.bilancio === 'esaurimento').length
    };
    res.json({ days, since, totals, ingredients: rows });
  } catch (err) { logError('GET /api/reports/ingredients', err); res.status(500).json({ error: err.message }); }
});

app.get('/api/reports/expenses', requireRole(['admin']), (req, res) => {
  try {
    const date = req.query.date || new Date().toISOString().split('T')[0];
    const month = date.slice(0, 7);
    const invs = db.prepare(`SELECT i.*, s.name AS supplier_name FROM invoices i JOIN suppliers s ON s.id = i.supplier_id WHERE i.restaurant_id = 1 AND substr(i.invoice_date, 1, 7) = ? ORDER BY i.invoice_date DESC`).all(month);
    const bySupplier = {};
    let totalCents = 0, paidCents = 0, unpaidCents = 0;
    for (const inv of invs) {
      totalCents += inv.total_cents;
      if (inv.is_paid) paidCents += inv.total_cents;
      else unpaidCents += inv.total_cents;
      if (!bySupplier[inv.supplier_id]) bySupplier[inv.supplier_id] = { name: inv.supplier_name, count: 0, total_cents: 0, unpaid_cents: 0 };
      bySupplier[inv.supplier_id].count += 1;
      bySupplier[inv.supplier_id].total_cents += inv.total_cents;
      if (!inv.is_paid) bySupplier[inv.supplier_id].unpaid_cents += inv.total_cents;
    }
    const today = new Date(date);
    const upcoming = db.prepare(`SELECT i.id, i.invoice_number, i.due_date, i.total_cents, i.is_paid, s.name AS supplier_name FROM invoices i JOIN suppliers s ON s.id = i.supplier_id WHERE i.restaurant_id = 1 AND i.is_paid = 0 AND i.due_date IS NOT NULL ORDER BY i.due_date ASC LIMIT 20`).all();
    const upcomingWithDays = upcoming.map(u => {
      const due = new Date(u.due_date);
      const diff = Math.round((due - today) / (1000 * 60 * 60 * 24));
      return { ...u, days_until: diff };
    });
    res.json({
      month,
      summary: { invoice_count: invs.length, total_cents: totalCents, paid_cents: paidCents, unpaid_cents: unpaidCents },
      by_supplier: Object.values(bySupplier).sort((a, b) => b.total_cents - a.total_cents),
      upcoming_due: upcomingWithDays
    });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Errore.' }); }
});

app.get('/api/reports/margin', requireRole(['admin']), (req, res) => {
  try {
    const date = req.query.date || new Date().toISOString().split('T')[0];
    const orders = db.prepare(`SELECT id FROM orders WHERE restaurant_id=1 AND date(created_at)=? AND status != 'annullato'`).all(date);
    const getItems = db.prepare(`SELECT oi.id, oi.menu_item_id, oi.second_menu_item_id, oi.quantity, oi.unit_price_cents FROM order_items oi WHERE oi.order_id = ?`);
    const getRecipe = db.prepare(`SELECT ingredient_id, quantity FROM recipe_items WHERE menu_item_id = ?`);
    const getIngCost = db.prepare(`SELECT cost_per_unit_cents, yield_percent FROM ingredients WHERE id = ?`);
    const getMods = db.prepare(`SELECT ingredient_id, action, half FROM order_item_modifiers WHERE order_item_id = ?`);
    const getMenuName = db.prepare(`SELECT name FROM menu_items WHERE id = ?`);
    const acc = {};
    function calcRecipeCost(menuItemId, mods, halfKey) {
      let cost = 0;
      const recipe = getRecipe.all(menuItemId);
      for (const ing of recipe) {
        const c = getIngCost.get(ing.ingredient_id);
        if (!c) continue;
        const ratio = 100 / (c.yield_percent || 100);
        let qtyG = ing.quantity;
        const m = (mods || []).find(x => x.ingredient_id === ing.ingredient_id && (x.half === halfKey || x.half === 'whole'));
        if (m && m.action === 'remove') qtyG = 0;
        cost += (qtyG / 1000) * c.cost_per_unit_cents * ratio;
      }
      for (const m of (mods || [])) {
        if (m.action !== 'add') continue;
        if (m.half !== 'whole' && m.half !== halfKey) continue;
        const c = getIngCost.get(m.ingredient_id);
        if (!c) continue;
        const ratio = 100 / (c.yield_percent || 100);
        cost += (50 / 1000) * c.cost_per_unit_cents * ratio;
      }
      return cost;
    }
    function addMenuItem(menuItemId, qty, revenueCents, costPerUnit) {
      if (!acc[menuItemId]) acc[menuItemId] = { name: (getMenuName.get(menuItemId) || {}).name || '?', qty: 0, revenue: 0, cost: 0 };
      acc[menuItemId].qty += qty;
      acc[menuItemId].revenue += revenueCents;
      acc[menuItemId].cost += costPerUnit * qty;
    }
    for (const o of orders) {
      const items = getItems.all(o.id);
      for (const it of items) {
        const mods = getMods.all(it.id);
        if (it.second_menu_item_id) {
          const costA = calcRecipeCost(it.menu_item_id, mods, 'first');
          const costB = calcRecipeCost(it.second_menu_item_id, mods, 'second');
          const revHalf = it.unit_price_cents / 2;
          addMenuItem(it.menu_item_id, it.quantity * 0.5, revHalf * it.quantity, costA);
          addMenuItem(it.second_menu_item_id, it.quantity * 0.5, revHalf * it.quantity, costB);
        } else {
          const cost = calcRecipeCost(it.menu_item_id, mods, 'whole');
          addMenuItem(it.menu_item_id, it.quantity, it.unit_price_cents * it.quantity, cost);
        }
      }
    }
    const rows = Object.entries(acc).map(([id, v]) => {
      const margin = v.revenue - v.cost;
      const pct = v.revenue > 0 ? Math.round((margin / v.revenue) * 100) : 0;
      return { menu_item_id: parseInt(id, 10), name: v.name, qty: Math.round(v.qty * 10) / 10, revenue_cents: Math.round(v.revenue), food_cost_cents: Math.round(v.cost), margin_cents: Math.round(margin), margin_percent: pct };
    }).sort((a, b) => b.margin_cents - a.margin_cents);
    res.json({ date, items: rows });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Errore.' }); }
});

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


// Error handler globale: logga ogni errore non gestito
app.use((err, req, res, next) => {
  logError('express', err, { method: req.method, url: req.url, body: req.body });
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Errore interno.' });
});

app.listen(PORT, () => console.log(`\n🍕 Server in ascolto su http://localhost:${PORT}\n`));
